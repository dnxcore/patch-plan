// Sets up a release contract of the visitor's own, with two shops, in about a minute.
import { Keypair } from '@stellar/stellar-sdk';
import * as actions from './chain/actions.ts';
import { DEMO_PRICE, FIRST_RELEASE_NOTE } from './chain/deployment.ts';
import { readFleet } from './chain/fleet.ts';
import { keySigner } from './chain/signer.ts';
import { chain, deployment, DEMO_PERIOD } from './config.ts';
import type { Session } from './session.ts';

export const SETUP_STEPS = [
  'Creating test accounts for Meera and two shop owners',
  'Handing out TUSD, the test dollar',
  'Meera deploys a release contract holding release 1',
  'corner-cafe pays 24 months and gets a till',
  'book-barn pays 1 month and gets a till',
  'Each till rings up a first sale',
];

export async function startDemo(onStep: (index: number) => void): Promise<Session> {
  const pairs = [Keypair.random(), Keypair.random(), Keypair.random()];
  const [meera, asha, ben] = pairs.map((pair) => keySigner(pair.secret()));

  onStep(0);
  await Promise.all(pairs.map((pair) => chain.fund(pair.publicKey())));
  onStep(1);
  await Promise.all(
    [meera!, asha!, ben!].map((who) => actions.claim(chain, who, deployment.faucet)),
  );
  onStep(2);
  const { id } = await actions.createFleet(
    chain,
    meera!,
    deployment.wasm.release,
    { token: deployment.token.contract, price: DEMO_PRICE, period: DEMO_PERIOD },
    deployment.wasm.till_v1,
    FIRST_RELEASE_NOTE,
  );
  onStep(3);
  await actions.openShop(chain, asha!, id, 'corner-cafe', 24);
  onStep(4);
  await actions.openShop(chain, ben!, id, 'book-barn', 1);
  onStep(5);
  const fleet = await readFleet(chain, id);
  const till = (name: string) => fleet.shops.find((shop) => shop.name === name)!.till;
  await Promise.all([
    actions.sell(chain, asha!, till('corner-cafe'), 120_000_000n),
    actions.sell(chain, ben!, till('book-barn'), 75_000_000n),
  ]);

  return {
    fleet: id,
    author: pairs[0]!.secret(),
    owners: { 'corner-cafe': pairs[1]!.secret(), 'book-barn': pairs[2]!.secret() },
    wallets: {},
    releaseTx: {},
  };
}
