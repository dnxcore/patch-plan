import { describe, expect, it } from 'vitest';
import type { Shop } from './chain/fleet.ts';
import { explain } from './chain/errors.ts';
import {
  duration,
  formatMoney,
  isPaid,
  isValidName,
  parseMoney,
  periodLabel,
  preview,
  releaseOfCode,
} from './model.ts';

const NOW = 1_800_000_000;
const shop = (name: string, secondsLeft: number, left = false): Shop => ({
  name,
  owner: 'G',
  till: 'C',
  paidUntil: NOW + secondsLeft,
  version: 1,
  left,
});

describe('money', () => {
  it('formats seven decimal places as cents', () => {
    expect(formatMoney(50_000_000n)).toBe('5.00');
    expect(formatMoney(123_456_700n)).toBe('12.34');
    expect(formatMoney(10_000_000_000n)).toBe('1,000.00');
    expect(formatMoney(-40_000_000n)).toBe('−4.00');
  });

  it('parses what a shop owner types, and nothing else', () => {
    expect(parseMoney('12')).toBe(120_000_000n);
    expect(parseMoney(' 4.5 ')).toBe(45_000_000n);
    expect(parseMoney('-4')).toBe(-40_000_000n);
    expect(parseMoney('0.05')).toBe(500_000n);
    for (const bad of ['', 'abc', '1.234', '1e9', '--2', '9999999999']) {
      expect(parseMoney(bad), bad).toBeNull();
    }
  });
});

describe('periods', () => {
  it('labels a demo month as a demo and a real month in days', () => {
    expect(periodLabel(60)).toBe('1 month = 1 min (demo speed)');
    expect(periodLabel(30 * 86_400)).toBe('1 month = 30 days');
  });

  it('writes durations', () => {
    expect(duration(-5)).toBe('0 s');
    expect(duration(59)).toBe('59 s');
    expect(duration(125)).toBe('2 min 5 s');
    expect(duration(7_260)).toBe('2 h 1 min');
    expect(duration(30 * 86_400)).toBe('30 days');
  });

  it('counts a shop as paid strictly before the second it runs out, like the contract', () => {
    expect(isPaid(shop('a', 1), NOW)).toBe(true);
    expect(isPaid(shop('a', 0), NOW)).toBe(false);
  });
});

describe('what a release would move', () => {
  const shops = [shop('paid', 500), shop('edge', 4), shop('lapsed', -1), shop('gone', 500, true)];

  it('moves paid shops only', () => {
    expect(preview(shops, false, NOW)).toEqual({
      moves: ['paid', 'edge'],
      stays: ['lapsed', 'gone'],
      onTheEdge: ['edge'],
    });
  });

  it('sends a security fix to everyone still following a tag', () => {
    expect(preview(shops, true, NOW)).toEqual({
      moves: ['paid', 'edge', 'lapsed'],
      stays: ['gone'],
      onTheEdge: [],
    });
  });
});

describe('names, hashes and errors', () => {
  it('matches the contract’s rule for shop names', () => {
    expect(isValidName('corner-cafe-2')).toBe(true);
    for (const bad of ['', 'Corner', 'a b', '@latest', 'x'.repeat(33)]) {
      expect(isValidName(bad), bad).toBe(false);
    }
  });

  it('names a piece of code by the newest release that used it', () => {
    const release = (version: number, code: string) => ({
      version,
      code,
      security: false,
      note: '',
      publishedAt: NOW,
    });
    const releases = [release(1, 'aa'), release(2, 'bb'), release(3, 'aa')];
    expect(releaseOfCode(releases, 'aa')).toBe(3);
    expect(releaseOfCode(releases, 'bb')).toBe(2);
    expect(releaseOfCode(releases, 'cc')).toBeNull();
  });

  it('puts contract errors into words, per contract', () => {
    const raw = 'HostError: Error(Contract, #1)\nEvent log';
    expect(explain(raw, 'till').message).toMatch(/more than zero/);
    expect(explain(raw, 'release').message).toMatch(/above zero/);
    expect(explain('Error(Contract, #10)', 'release').message).toBe(
      'Not enough TUSD in this account.',
    );
    expect(explain('Error(Contract, #8)', 'release').code).toBe(8);
    expect(explain('boom\nmore', 'other').message).toBe(
      'The network refused the transaction: boom',
    );
  });
});
