/** What `npm run deploy` writes to deployments/<network>.json. No secrets: public ids only. */
export interface Deployment {
  network: 'testnet' | 'local';
  deployedAt: string;
  token: { code: string; issuer: string; contract: string };
  faucet: string;
  /** Hex Wasm hashes, uploaded and ready to use. */
  wasm: {
    release: string;
    faucet: string;
    till_v1: string;
    till_v2: string;
    till_v3: string;
    /** A release that tries to take the owner's money. For showing that the page refuses it. */
    till_greedy: string;
  };
  /** One recorded run of the whole product, for anyone to check. */
  record: {
    fleet: string;
    price: string;
    period: number;
    /** `tags` lists the shop tags the transaction wrote, when it moved any code. */
    transactions: { step: string; hash: string; tags: string[] }[];
    finalShops: {
      name: string;
      till: string;
      version: number;
      codeHash: string;
      followsTag: boolean;
    }[];
  };
}

/** The releases the demo author can publish after release 1, in order. */
export const NEXT_RELEASES = [
  {
    build: 'till_v2',
    note: 'Adds the discount key',
    security: false,
  },
  {
    build: 'till_v3',
    note: 'Security fix: a sale must be above zero',
    security: true,
  },
] as const;

export const FIRST_RELEASE_NOTE = 'First release: ring up sales';
export const DEMO_PRICE = 5n * 10_000_000n;
