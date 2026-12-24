// The test keys this browser made. They hold worthless testnet money and stay in localStorage.
import { chain } from './config.ts';

export interface Session {
  fleet: string;
  author: string;
  /** Secret keys of the shops this browser owns, by shop name. */
  owners: Record<string, string>;
  /** Shops owned by a Freighter account, by shop name. */
  wallets: Record<string, string>;
  /** Transactions of releases published from this browser, by release number. */
  releaseTx: Record<number, string>;
}

const KEY = `patch-plan:${chain.network.name}:session`;

export function loadSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
    return value && typeof value.fleet === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}
