import { useCallback, useEffect, useRef, useState } from 'react';
import {
  codeFunctions,
  readBook,
  readFleet,
  readLiveCode,
  tokenBalance,
  type Book,
  type Fleet,
  type LiveCode,
  type Shop,
} from './chain/fleet.ts';
import { chain } from './config.ts';

/** Runs `load` now, every `every` ms, and whenever `refresh` is called. */
function usePolled<T>(load: () => Promise<T>, key: string, every = 4000) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key });
  const [tick, setTick] = useState(0);
  const latest = useRef(load);
  latest.current = load;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try {
        const data = await latest.current();
        if (!stopped) setState({ key, data });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!stopped) setState((old) => ({ ...old, key, error: message }));
      }
      if (!stopped) timer = setTimeout(run, every);
    };
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [key, every, tick]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  // Never show one contract's data under another's name.
  const current = state.key === key ? state : { key };
  return { ...current, refresh };
}

export function useFleet(id: string) {
  return usePolled<Fleet>(() => readFleet(chain, id), id);
}

export interface TillState {
  code: LiveCode;
  book: Book;
  /** What the running code can do, read from the code itself. */
  functions: string[];
  balance: bigint;
}

export function useTill(shop: Shop, token: string) {
  return usePolled<TillState>(async () => {
    const code = await readLiveCode(chain, shop.till);
    const [book, functions, balance] = await Promise.all([
      readBook(chain, shop.till),
      codeFunctions(chain, code.hash),
      tokenBalance(chain, token, shop.owner),
    ]);
    return { code, book, functions, balance };
  }, shop.till);
}

export function useBalance(token: string, holder: string) {
  return usePolled(() => tokenBalance(chain, token, holder), `${token}:${holder}`);
}

/** The network's clock, in seconds, ticking once a second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const offset = useRef(0);
  useEffect(() => {
    // Correct a wrong computer clock. A ledger closes every few seconds, so ignore less.
    chain.server
      .getLatestLedger()
      .then((ledger) => {
        const difference = Number(ledger.closeTime) - Date.now() / 1000;
        if (Math.abs(difference) > 15) offset.current = difference;
      })
      .catch(() => {});
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000 + offset.current)), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
