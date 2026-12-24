// Every transaction the page or a script can send.
import { Address, Contract, Operation, nativeToScVal, type xdr } from '@stellar/stellar-sdk';
import type { Chain, Sent } from './client.ts';
import { text, unhex } from './fleet.ts';
import type { Signer } from './signer.ts';

const u32 = (value: number) => nativeToScVal(value, { type: 'u32' });
const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
const bytes = (hex: string) => nativeToScVal(unhex(hex), { type: 'bytes' });
const flag = (value: boolean) => nativeToScVal(value, { type: 'bool' });
const address = (value: string) => new Address(value).toScVal();

function call(contractId: string, method: string, ...args: xdr.ScVal[]) {
  return new Contract(contractId).call(method, ...args);
}

export interface NewTerms {
  token: string;
  price: bigint;
  period: number;
}

/** Deploys a release contract of one's own. The signer becomes its author. */
export async function createFleet(
  chain: Chain,
  author: Signer,
  releaseWasm: string,
  terms: NewTerms,
  firstCode: string,
  note: string,
): Promise<Sent & { id: string }> {
  const terms_ = nativeToScVal(
    {
      author: author.publicKey,
      period: BigInt(terms.period),
      price: terms.price,
      token: terms.token,
    },
    {
      type: {
        author: ['symbol', 'address'],
        period: ['symbol', 'u64'],
        price: ['symbol', 'i128'],
        token: ['symbol', 'address'],
      },
    },
  );
  const sent = await chain.send(
    author,
    Operation.createCustomContract({
      address: new Address(author.publicKey),
      wasmHash: unhex(releaseWasm),
      constructorArgs: [terms_, bytes(firstCode), text(note)],
    }),
    'release',
  );
  return { ...sent, id: sent.value as string };
}

export function claim(chain: Chain, who: Signer, faucet: string): Promise<Sent> {
  return chain.send(who, call(faucet, 'claim', address(who.publicKey)), 'faucet');
}

export function publish(
  chain: Chain,
  author: Signer,
  fleet: string,
  code: string,
  security: boolean,
  note: string,
): Promise<Sent> {
  return chain.send(
    author,
    call(fleet, 'publish', bytes(code), flag(security), text(note)),
    'release',
  );
}

export function openShop(
  chain: Chain,
  owner: Signer,
  fleet: string,
  name: string,
  months: number,
): Promise<Sent> {
  return chain.send(
    owner,
    call(fleet, 'open_shop', address(owner.publicKey), text(name), u32(months)),
    'release',
  );
}

export function renew(
  chain: Chain,
  owner: Signer,
  fleet: string,
  name: string,
  months: number,
  version: number,
): Promise<Sent> {
  return chain.send(owner, call(fleet, 'renew', text(name), u32(months), u32(version)), 'release');
}

/** A call into a till: signed only if the till asks for nothing but that call. */
function tillCall(
  chain: Chain,
  owner: Signer,
  till: string,
  method: string,
  ...args: xdr.ScVal[]
): Promise<Sent> {
  return chain.send(owner, call(till, method, ...args), 'till', { contractId: till, method });
}

export function sell(chain: Chain, owner: Signer, till: string, amount: bigint): Promise<Sent> {
  return tillCall(chain, owner, till, 'sell', i128(amount));
}

export function discountSale(
  chain: Chain,
  owner: Signer,
  till: string,
  amount: bigint,
  percent: number,
): Promise<Sent> {
  return tillCall(chain, owner, till, 'discount_sale', i128(amount), u32(percent));
}

export function leave(chain: Chain, owner: Signer, till: string): Promise<Sent> {
  return tillCall(chain, owner, till, 'leave');
}
