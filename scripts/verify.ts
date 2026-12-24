// Checks the recorded testnet run against the network itself. Sends nothing and needs no key.
//
//   npm run verify
import { readFileSync } from 'node:fs';
import { Address, Contract, contract, xdr } from '@stellar/stellar-sdk';
import type { Deployment } from '../web/src/chain/deployment.ts';
import { readFleet, readLiveCode, tagsWritten, unhex } from '../web/src/chain/fleet.ts';
import { chosenNetwork, codeKey, connect } from './lib.ts';

const network = chosenNetwork();
const chain = connect(network);
const deployment = JSON.parse(readFileSync(`deployments/${network}.json`, 'utf8')) as Deployment;
const { record, wasm } = deployment;
let failures = 0;

function check(ok: boolean, what: string): void {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`);
  if (!ok) failures++;
}

console.log('The recorded transactions');
for (const { step, hash, tags } of record.transactions) {
  let succeeded: boolean;
  if (network === 'testnet') {
    // Horizon keeps history; the RPC server forgets transactions after a few days.
    const response = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    succeeded = response.ok && ((await response.json()) as { successful: boolean }).successful;
  } else {
    succeeded = (await chain.server.getTransaction(hash)).status === 'SUCCESS';
  }
  check(succeeded, `${hash.slice(0, 8)} ${step}`);
  const written = await tagsWritten(chain, hash);
  if (written === null) {
    console.log('        (the RPC server no longer keeps its ledger changes)');
  } else if (tags.length || written.length) {
    check(
      written.join() === tags.join(),
      `        tags written in that one transaction: ${written.join(', ') || 'none'}`,
    );
  }
}

if (network === 'testnet') {
  console.log('The full-fleet measurement (npm run measure)');
  const scale = JSON.parse(readFileSync('deployments/testnet-scale.json', 'utf8')) as {
    shops: number;
    publish: { hash: string; shopTagsWritten: number; entriesWritten: number };
  };
  const response = await fetch(
    `https://horizon-testnet.stellar.org/transactions/${scale.publish.hash}`,
  );
  check(
    response.ok && ((await response.json()) as { successful: boolean }).successful,
    `${scale.publish.hash.slice(0, 8)} one publish to ${scale.shops} shops`,
  );
  const written = await tagsWritten(chain, scale.publish.hash);
  if (written === null) {
    console.log('        (the RPC server no longer keeps its ledger changes)');
  } else {
    check(
      written.length === scale.publish.shopTagsWritten,
      `        shop tags written in that one transaction: ${written.length}`,
    );
  }
}

console.log('The release contract');
const fleet = await readFleet(chain, record.fleet);
check(
  fleet.releases.map((release) => release.code).join() ===
    [wasm.till_v1, wasm.till_v2, wasm.till_v3].join(),
  'holds releases 1, 2 and 3 with the recorded code hashes',
);
check(fleet.releases[2]?.security === true, 'release 3 is marked as a security fix');

const functions = contract.Spec.fromWasm(
  await chain.server.getContractWasmByHash(unhex(wasm.release)),
)
  .funcs()
  .map((f) => f.name.toString())
  .sort();
check(
  functions.join() === '__constructor,leave,max_shops,open_shop,publish,releases,renew,shops,terms',
  `exports only: ${functions.join(', ')} (no upgrade, no tag setter)`,
);

console.log('The shops');
for (const expected of record.finalShops) {
  const shop = fleet.shops.find((s) => s.name === expected.name);
  const live = await readLiveCode(chain, expected.till);
  check(
    shop?.version === expected.version &&
      live.hash === expected.codeHash &&
      (live.tag === expected.name) === expected.followsTag,
    `${expected.name}: release ${expected.version}, code ${live.hash.slice(0, 8)}, ` +
      (live.tag ? `follows tag "${live.tag}"` : 'left its tag, holds its own hash'),
  );
}

console.log('Lifetimes');
const contractData = (id: string, key: xdr.ScVal) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const instance = (id: string) => new Contract(id).getFootprint();
const keys: [string, xdr.LedgerKey][] = [
  ['release contract', instance(record.fleet)],
  ['release list', contractData(record.fleet, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Releases')]))],
  ['shop list', contractData(record.fleet, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Shops')]))],
  ['tag @latest', contractData(record.fleet, xdr.ScVal.scvExecutableTag('@latest'))],
  ['TUSD contract', instance(deployment.token.contract)],
  ['faucet', instance(deployment.faucet)],
  ...record.finalShops.flatMap((shop): [string, xdr.LedgerKey][] => [
    [`till ${shop.name}`, instance(shop.till)],
    [`tag ${shop.name}`, contractData(record.fleet, xdr.ScVal.scvExecutableTag(shop.name))],
  ]),
  ...Object.entries(wasm).map(([name, hash]): [string, xdr.LedgerKey] => [
    `code ${name}`,
    codeKey(hash),
  ]),
];

const latest = await chain.server.getLatestLedger();
// The close rate is measured over the last 1,000 ledgers, or as many as a young network has.
const { oldestLedger } = await chain.server.getHealth();
const past = await chain.server.getLedgers({
  startLedger: Math.max(latest.sequence - 1000, oldestLedger, 2),
  pagination: { limit: 1 },
});
const first = past.ledgers[0];
const secondsPerLedger = first
  ? (Number(latest.closeTime) - Number(first.ledgerCloseTime)) / (latest.sequence - first.sequence)
  : NaN;
const age = (Date.now() - Date.parse(deployment.deployedAt)) / 86_400_000;
let shortest = { days: Infinity, what: 'nothing' };
for (const [what, key] of keys) {
  const { entries } = await chain.server.getLedgerEntries(key);
  const liveUntil = entries[0]?.liveUntilLedgerSeq ?? 0;
  const days = age + ((liveUntil - latest.sequence) * secondsPerLedger) / 86_400;
  // A missing entry or a bad number must fail the check, not slip past the comparison.
  if (!entries[0] || !Number.isFinite(days)) shortest = { days: 0, what: `${what} (not found)` };
  else if (days < shortest.days) shortest = { days, what };
}
// A private network has its own, shorter limits.
const wanted = network === 'testnet' ? 120 : 0.1;
check(
  shortest.days >= wanted,
  `${keys.length} entries live at least ${Math.floor(shortest.days)} days from deployment ` +
    `(shortest: ${shortest.what}; ledgers close every ${secondsPerLedger.toFixed(1)} s)`,
);

console.log(failures ? `\n${failures} check(s) failed.` : '\nEverything checks out.');
process.exit(failures ? 1 : 0);
