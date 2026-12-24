import {
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
  rpc,
} from '@stellar/stellar-sdk';
import { Chain } from '../web/src/chain/client.ts';
import { NETWORKS, type NetworkName } from '../web/src/chain/network.ts';
import { keySigner, type Signer } from '../web/src/chain/signer.ts';

/** About 170 days of five-second ledgers. A private network allows less, and needs less. */
export function extendTo(network: NetworkName): number {
  return network === 'testnet' ? 170 * 17_280 : 100_000;
}

export function chosenNetwork(): NetworkName {
  const name = process.argv[2] ?? 'testnet';
  if (name !== 'testnet' && name !== 'local') {
    throw new Error(`Unknown network "${name}": use testnet or local`);
  }
  return name;
}

export function connect(name: NetworkName): Chain {
  return new Chain(NETWORKS[name]);
}

/** A funded throwaway test account. Its secret is never written anywhere. */
export async function newAccount(chain: Chain): Promise<Signer> {
  const pair = Keypair.random();
  await chain.fund(pair.publicKey());
  return keySigner(pair.secret());
}

export async function upload(chain: Chain, who: Signer, wasm: Uint8Array): Promise<string> {
  const sent = await chain.send(who, Operation.uploadContractWasm({ wasm }), 'other');
  return Array.from(sent.value as Uint8Array, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Pushes out the expiry of ledger entries that no contract call would extend for us. */
export async function extendTtl(chain: Chain, who: Signer, keys: xdr.LedgerKey[]): Promise<void> {
  const account = await chain.server.getAccount(who.publicKey);
  const transaction = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: chain.network.passphrase,
  })
    .addOperation(Operation.extendFootprintTtl({ extendTo: extendTo(chain.network.name) }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .setTimeout(90)
    .build();
  const prepared = await chain.server.prepareTransaction(transaction);
  const sent = await chain.server.sendTransaction(
    await who.sign(prepared, chain.network.passphrase),
  );
  const done = await chain.server.pollTransaction(sent.hash, { attempts: 60 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Could not extend TTL: ${done.status}`);
  }
}

export function codeKey(hash: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({
      hash: new xdr.Hash(Uint8Array.from(Buffer.from(hash, 'hex'))),
    }),
  );
}
