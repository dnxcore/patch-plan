// Everything the page shows, read from the network.
import { Address, contract, nativeToScVal } from '@stellar/stellar-sdk';
import type { Chain } from './client.ts';

export interface Terms {
  author: string;
  token: string;
  price: bigint;
  /** Seconds in one paid period. */
  period: number;
}

export interface Release {
  version: number;
  /** Hex of the Wasm hash. */
  code: string;
  security: boolean;
  note: string;
  publishedAt: number;
}

export interface Shop {
  name: string;
  owner: string;
  till: string;
  paidUntil: number;
  version: number;
  left: boolean;
}

export interface Fleet {
  id: string;
  terms: Terms;
  releases: Release[];
  shops: Shop[];
}

/** How the network finds a till's code right now. */
export interface LiveCode {
  /** Hex of the Wasm hash the network will run at the till's next call. */
  hash: string;
  /** The tag the till follows, or null once it has left and holds a hash of its own. */
  tag: string | null;
}

export interface Book {
  sales: number;
  total: bigint;
  last: bigint;
}

interface RawRelease {
  code: Uint8Array;
  security: boolean;
  note: string;
  published_at: bigint;
}

interface RawShop {
  name: string;
  owner: string;
  till: string;
  paid_until: bigint;
  version: number;
  left: boolean;
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function unhex(text: string): Uint8Array {
  return Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

export async function readFleet(chain: Chain, id: string): Promise<Fleet> {
  const [terms, releases, shops] = await Promise.all([
    chain.view(id, 'terms') as Promise<{
      author: string;
      token: string;
      price: bigint;
      period: bigint;
    }>,
    chain.view(id, 'releases') as Promise<RawRelease[]>,
    chain.view(id, 'shops') as Promise<RawShop[]>,
  ]);
  return {
    id,
    terms: { ...terms, period: Number(terms.period) },
    releases: releases.map((release, index) => ({
      version: index + 1,
      code: hex(release.code),
      security: release.security,
      note: release.note,
      publishedAt: Number(release.published_at),
    })),
    shops: shops.map((shop) => ({
      name: shop.name,
      owner: shop.owner,
      till: shop.till,
      paidUntil: Number(shop.paid_until),
      version: shop.version,
      left: shop.left,
    })),
  };
}

/**
 * Reads a till's code from the ledger entries themselves, without asking any contract: the
 * till's instance names either a hash or a tag, and the tag's entry holds the hash.
 */
export async function readLiveCode(chain: Chain, till: string): Promise<LiveCode> {
  const instance = await chain.server.getContractInstance(till);
  const executable = instance.executable;
  if (executable.type === 'contractExecutableExternalRef') {
    const hash = await chain.server.getExternalRefWasmHash(executable.externalRef);
    return { hash: hex(hash), tag: executable.externalRef.tag.toString() };
  }
  if (executable.type === 'contractExecutableWasm') {
    return { hash: hex(executable.wasmHash.value), tag: null };
  }
  throw new Error(`${till} is not a Wasm contract`);
}

export async function readBook(chain: Chain, till: string): Promise<Book> {
  return (await chain.view(till, 'book')) as Book;
}

const functionsByHash = new Map<string, Promise<string[]>>();

/** The functions a piece of code exports, read from the interface inside the Wasm. */
export function codeFunctions(chain: Chain, hash: string): Promise<string[]> {
  const key = `${chain.network.name}:${hash}`;
  let found = functionsByHash.get(key);
  if (!found) {
    found = chain.server.getContractWasmByHash(unhex(hash)).then((wasm) =>
      contract.Spec.fromWasm(wasm)
        .funcs()
        .map((f) => f.name.toString()),
    );
    found.catch(() => functionsByHash.delete(key));
    functionsByHash.set(key, found);
  }
  return found;
}

export async function tokenBalance(chain: Chain, token: string, holder: string): Promise<bigint> {
  try {
    return (await chain.view(token, 'balance', [new Address(holder).toScVal()])) as bigint;
  } catch {
    return 0n; // no trustline yet
  }
}

export function text(value: string) {
  return nativeToScVal(value, { type: 'string' });
}

/**
 * The shop tags one transaction wrote, taken from the ledger changes the network recorded for
 * it. This is what shows that a release reached some shops and not others in a single
 * transaction. Returns null once the RPC server no longer keeps the transaction.
 */
export async function tagsWritten(chain: Chain, hash: string): Promise<string[] | null> {
  const found = await chain.server.getTransaction(hash);
  if (found.status !== 'SUCCESS') return null;
  const meta = found.resultMetaXdr;
  if (meta.type !== 'v4') return null;
  const tags = new Set<string>();
  for (const operation of meta.value.operations) {
    for (const change of operation.changes) {
      if (change.type !== 'ledgerEntryCreated' && change.type !== 'ledgerEntryUpdated') continue;
      const data = change.value.data;
      if (data.type !== 'contractData') continue;
      const key = data.value.key;
      if (key.type === 'scvExecutableTag') tags.add(key.executableTag.toString());
    }
  }
  tags.delete('@latest');
  return [...tags].sort();
}
