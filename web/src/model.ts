// Pure rules for what the page says. No network, no React: tested in model.test.ts.
import type { Release, Shop } from './chain/fleet.ts';

const UNIT = 10_000_000n; // seven decimal places

export function formatMoney(amount: bigint): string {
  const sign = amount < 0n ? '−' : '';
  const value = amount < 0n ? -amount : amount;
  const cents = (value % UNIT) / 100_000n;
  return `${sign}${(value / UNIT).toLocaleString('en-US')}.${String(cents).padStart(2, '0')}`;
}

/** "12", "12.5" or "-4.25" as an amount; null for anything else. */
export function parseMoney(text: string): bigint | null {
  const match = /^\s*(-?)(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!match) return null;
  const [, sign, whole, fraction = ''] = match;
  const value = BigInt(whole!) * UNIT + BigInt(fraction.padEnd(2, '0')) * 100_000n;
  return sign ? -value : value;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  if (s < 2 * 86_400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86_400)} days`;
}

/** What "one month" means on this release contract. */
export function periodLabel(seconds: number): string {
  if (seconds >= 86_400 && seconds % 86_400 === 0) return `1 month = ${seconds / 86_400} days`;
  return `1 month = ${duration(seconds)} (demo speed)`;
}

export function isPaid(shop: Shop, now: number): boolean {
  return shop.paidUntil > now;
}

export interface Preview {
  moves: string[];
  stays: string[];
  /** Shops so close to lapsing that the network's clock decides. */
  onTheEdge: string[];
}

/** Which tags a release published right now would move. The contract decides; this only warns. */
export function preview(shops: Shop[], security: boolean, now: number): Preview {
  const result: Preview = { moves: [], stays: [], onTheEdge: [] };
  for (const shop of shops) {
    if (shop.left) result.stays.push(shop.name);
    else if (security || isPaid(shop, now)) {
      result.moves.push(shop.name);
      if (!security && shop.paidUntil - now < 10) result.onTheEdge.push(shop.name);
    } else result.stays.push(shop.name);
  }
  return result;
}

export function isValidName(name: string): boolean {
  return /^[a-z0-9-]{1,32}$/.test(name);
}

export function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}

/** The newest release whose code this is. */
export function releaseOfCode(releases: Release[], code: string): number | null {
  for (let i = releases.length - 1; i >= 0; i--) {
    if (releases[i]!.code === code) return releases[i]!.version;
  }
  return null;
}
