/** Which contract was being called, since each numbers its errors from 1. */
export type Target = 'release' | 'till' | 'faucet' | 'other';

export const RELEASE_ERRORS: Record<number, string> = {
  1: 'The price and the period must be above zero.',
  2: 'A shop name is 1 to 32 characters: a-z, 0-9 and "-".',
  3: 'A shop with that name already exists.',
  4: 'This release contract is full: 180 shops.',
  5: 'One payment covers 1 to 24 periods.',
  6: 'No shop has that name.',
  7: 'This shop left the service, so it can no longer pay for releases.',
  8: 'A newer release came out since you looked. Nothing was charged: check it and pay again.',
  9: 'A release note is at most 80 characters.',
};

export const TILL_ERRORS: Record<number, string> = {
  1: 'A sale has to be more than zero. (Release 3 added that check.)',
  2: 'A discount is between 1 and 90 percent.',
};

export class ChainError extends Error {
  /** The contract's own error number, when it was the contract that said no. */
  readonly code: number | null;

  constructor(message: string, code: number | null = null) {
    super(message);
    this.name = 'ChainError';
    this.code = code;
  }
}

/** Turns a failed simulation into something a shop owner can read. */
export function explain(raw: string, target: Target): ChainError {
  const found = /Error\(Contract, #(\d+)\)/.exec(raw);
  // The token's own numbers for "balance too low" and "no trustline". Ours stop at 9.
  const tokenSaysNo = target === 'release' && (found?.[1] === '10' || found?.[1] === '13');
  if (tokenSaysNo || /balance is not sufficient/i.test(raw)) {
    return new ChainError('Not enough TUSD in this account.');
  }
  if (found) {
    const code = Number(found[1]);
    const table = target === 'release' ? RELEASE_ERRORS : target === 'till' ? TILL_ERRORS : {};
    const known = table[code];
    if (known) return new ChainError(known, code);
  }
  const firstLine = raw.split('\n')[0] ?? raw;
  return new ChainError(`The network refused the transaction: ${firstLine}`);
}
