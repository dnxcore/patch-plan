// Fills a release contract to its cap on testnet and publishes once, to show that a full fleet
// fits in one transaction. Takes about twenty minutes: one transaction per shop.
//
//   npm run measure
import { readFileSync, writeFileSync } from 'node:fs';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import * as actions from '../web/src/chain/actions.ts';
import { DEMO_PRICE, FIRST_RELEASE_NOTE, type Deployment } from '../web/src/chain/deployment.ts';
import { readFleet, tagsWritten } from '../web/src/chain/fleet.ts';
import { sleep } from '../web/src/chain/client.ts';
import { chosenNetwork, connect, newAccount } from './lib.ts';

const network = chosenNetwork();
const chain = connect(network);
const deployment = JSON.parse(readFileSync(`deployments/${network}.json`, 'utf8')) as Deployment;
const { wasm, faucet, token } = deployment;
const thirtyDays = 30 * 86_400;

const [author, owner] = await Promise.all([newAccount(chain), newAccount(chain)]);
await actions.claim(chain, author, faucet);
await actions.claim(chain, owner, faucet);
const { id: fleet } = await actions.createFleet(
  chain,
  author,
  wasm.release,
  { token: token.contract, price: DEMO_PRICE, period: thirtyDays },
  wasm.till_v1,
  FIRST_RELEASE_NOTE,
);
const max = Number(await chain.view(fleet, 'max_shops'));
console.log(`fleet ${fleet}, cap ${max}`);

for (let n = 1; n <= max; n++) {
  const name = `shop-${String(n).padStart(3, '0')}`;
  for (let attempt = 1; ; attempt++) {
    try {
      await actions.openShop(chain, owner, fleet, name, 1);
      break;
    } catch (error) {
      // "Already exists" means an earlier attempt did land.
      if (String(error).includes('already exists')) break;
      if (attempt >= 5) throw error;
      console.log(`  ${name}: ${String(error)}; trying again`);
      await sleep(5000);
    }
  }
  if (n % 20 === 0) console.log(`  ${n} shops`);
}

let refused = '';
try {
  await actions.openShop(chain, owner, fleet, 'one-too-many', 1);
} catch (error) {
  refused = error instanceof Error ? error.message : String(error);
}
console.log(`shop ${max + 1}: ${refused}`);

const sent = await actions.publish(chain, author, fleet, wasm.till_v2, false, 'Full fleet release');
const tags = await tagsWritten(chain, sent.hash);
const found = await chain.server.getTransaction(sent.hash);
if (found.status !== 'SUCCESS') throw new Error('Publish transaction not found');
const transaction = TransactionBuilder.fromXDR(
  found.envelopeXdr.toXDR('base64'),
  chain.network.passphrase,
);
const ext = (transaction.toEnvelope() as any).value.tx.ext;
const resources = ext.value.resources;
const after = await readFleet(chain, fleet);

const result = {
  network,
  measuredAt: new Date().toISOString(),
  fleet,
  shops: after.shops.length,
  shopsOnRelease2: after.shops.filter((shop) => shop.version === 2).length,
  shopOverTheCap: refused,
  publish: {
    hash: sent.hash,
    shopTagsWritten: tags?.length ?? null,
    entriesWritten: resources.footprint.readWrite.length,
    entriesReadOnly: resources.footprint.readOnly.length,
    instructions: resources.instructions,
    writeBytes: resources.writeBytes,
  },
};
writeFileSync(`deployments/${network}-scale.json`, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
