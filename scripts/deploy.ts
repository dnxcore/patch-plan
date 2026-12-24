// Puts Patch Plan on a network and records one full run of it.
//
//   stellar contract build
//   npm run deploy                 # testnet
//   npm run deploy -- local        # the private network from `npm run local`
//
// Every account is made for this run and funded by friendbot. No key is kept.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Address, Asset, Contract, Operation } from '@stellar/stellar-sdk';
import * as actions from '../web/src/chain/actions.ts';
import {
  DEMO_PRICE,
  FIRST_RELEASE_NOTE,
  NEXT_RELEASES,
  type Deployment,
} from '../web/src/chain/deployment.ts';
import { readFleet, readLiveCode, tagsWritten } from '../web/src/chain/fleet.ts';
import { sleep } from '../web/src/chain/client.ts';
import { chosenNetwork, codeKey, connect, extendTtl, newAccount, upload } from './lib.ts';

const PERIOD = 60;
const network = chosenNetwork();
const chain = connect(network);

const wasm = (name: string) => readFileSync(`target/wasm32v1-none/release/${name}.wasm`);

console.log(`Deploying to ${network}`);
const deployer = await newAccount(chain);
const hashes = {
  release: await upload(chain, deployer, wasm('patch_plan_release')),
  faucet: await upload(chain, deployer, wasm('patch_plan_faucet')),
  till_v1: await upload(chain, deployer, wasm('till_v1')),
  till_v2: await upload(chain, deployer, wasm('till_v2')),
  till_v3: await upload(chain, deployer, wasm('till_v3')),
  till_greedy: await upload(chain, deployer, wasm('till_greedy')),
};
console.log('  code uploaded');

// TUSD: a classic test asset, its asset contract, and a faucet that is that contract's admin.
const asset = new Asset('TUSD', deployer.publicKey);
await chain.send(deployer, Operation.createStellarAssetContract({ asset }), 'other');
const token = asset.contractId(chain.network.passphrase);
const faucet = (
  await chain.send(
    deployer,
    Operation.createCustomContract({
      address: new Address(deployer.publicKey),
      wasmHash: Buffer.from(hashes.faucet, 'hex'),
      constructorArgs: [new Address(token).toScVal()],
    }),
    'faucet',
  )
).value as string;
await chain.send(
  deployer,
  new Contract(token).call('set_admin', new Address(faucet).toScVal()),
  'other',
);
console.log(`  test dollar ${token}, faucet ${faucet}`);

// The recorded run.
const transactions: Deployment['record']['transactions'] = [];
async function record(step: string, sent: Promise<{ hash: string }>): Promise<void> {
  const { hash } = await sent;
  const tags = await tagsWritten(chain, hash);
  if (tags === null) throw new Error(`Could not read back ${hash}`);
  transactions.push({ step, hash, tags });
  console.log(`  ${step}: ${hash}`);
}

const [meera, asha, ben, chidi] = await Promise.all([
  newAccount(chain),
  newAccount(chain),
  newAccount(chain),
  newAccount(chain),
]);
await Promise.all([meera, asha, ben, chidi].map((who) => actions.claim(chain, who, faucet)));

const created = await actions.createFleet(
  chain,
  meera,
  hashes.release,
  { token, price: DEMO_PRICE, period: PERIOD },
  hashes.till_v1,
  FIRST_RELEASE_NOTE,
);
const fleet = created.id;
await record('Create the release contract with release 1', Promise.resolve(created));
await record(
  'corner-cafe pays 24 periods and gets a till',
  actions.openShop(chain, asha, fleet, 'corner-cafe', 24),
);
await record('book-barn pays 1 period', actions.openShop(chain, ben, fleet, 'book-barn', 1));
await record(
  'market-stall pays 24 periods',
  actions.openShop(chain, chidi, fleet, 'market-stall', 24),
);

let state = await readFleet(chain, fleet);
const till = (name: string): string => state.shops.find((shop) => shop.name === name)!.till;
await record(
  'corner-cafe rings up 12.00',
  actions.sell(chain, asha, till('corner-cafe'), 120_000_000n),
);
await record('book-barn rings up 7.50', actions.sell(chain, ben, till('book-barn'), 75_000_000n));

async function lapse(name: string): Promise<void> {
  state = await readFleet(chain, fleet);
  const until = state.shops.find((shop) => shop.name === name)!.paidUntil;
  const wait = until - Math.floor(Date.now() / 1000) + 8;
  if (wait > 0) {
    console.log(`  waiting ${wait}s for ${name} to lapse`);
    await sleep(wait * 1000);
  }
}

const [second, third] = NEXT_RELEASES;
await lapse('book-barn');
await record(
  'Publish release 2: moves corner-cafe and market-stall, not the lapsed book-barn',
  actions.publish(chain, meera, fleet, hashes[second.build], second.security, second.note),
);
await record(
  'market-stall leaves and keeps release 2 for good',
  actions.leave(chain, chidi, till('market-stall')),
);
await record(
  'book-barn renews: the payment and the move to release 2 are one transaction',
  actions.renew(chain, ben, fleet, 'book-barn', 1, 2),
);
await lapse('book-barn');
await record(
  'Publish release 3 as a security fix: reaches the lapsed book-barn too',
  actions.publish(chain, meera, fleet, hashes[third.build], third.security, third.note),
);

state = await readFleet(chain, fleet);
const finalShops: Deployment['record']['finalShops'] = await Promise.all(
  state.shops.map(async (shop) => {
    const live = await readLiveCode(chain, shop.till);
    return {
      name: shop.name,
      till: shop.till,
      version: shop.version,
      codeHash: live.hash,
      followsTag: live.tag !== null,
    };
  }),
);

// Contracts extend their own instances and tags. Code nothing runs yet is extended here.
await extendTtl(chain, deployer, [
  ...Object.values(hashes).map(codeKey),
  new Contract(token).getFootprint(),
  new Contract(faucet).getFootprint(),
  new Contract(fleet).getFootprint(),
]);
console.log('  lifetimes extended');

const deployment: Deployment = {
  network,
  deployedAt: new Date().toISOString(),
  token: { code: asset.code, issuer: deployer.publicKey, contract: token },
  faucet,
  wasm: hashes,
  record: {
    fleet,
    price: String(DEMO_PRICE),
    period: PERIOD,
    transactions,
    finalShops,
  },
};
mkdirSync('deployments', { recursive: true });
writeFileSync(`deployments/${network}.json`, `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`Wrote deployments/${network}.json`);
