import { useCallback, useState } from 'react';
import { tagsWritten, type Shop } from './chain/fleet.ts';
import { keySigner, type Signer } from './chain/signer.ts';
import { chain, deployment, DEMO_PERIOD } from './config.ts';
import { AuthorView } from './components/AuthorView.tsx';
import { Hash, Problem } from './components/bits.tsx';
import { ReleaseDesk } from './components/ReleaseDesk.tsx';
import { ShopView } from './components/ShopView.tsx';
import { TillCard } from './components/TillCard.tsx';
import { SETUP_STEPS, startDemo } from './demo.ts';
import { useFleet, useNow } from './hooks.ts';
import { periodLabel } from './model.ts';
import { loadSession, saveSession, type Session } from './session.ts';
import { freighterSigner } from './wallet.ts';

/** The recorded run's release transactions, so a visitor without a key can open them too. */
const RECORDED_RELEASES = Object.fromEntries(
  deployment.record.transactions.flatMap(({ step, hash }): [number, string][] => {
    const match = /^(?:Create the release contract with|Publish) release (\d+)/.exec(step);
    return match ? [[Number(match[1]), hash]] : [];
  }),
);

const VIEWS = ['Counter', 'Author', 'Shop owner'] as const;
type View = (typeof VIEWS)[number];

interface Note {
  title: string;
  hash: string;
  /** Tags written by the transaction; undefined while reading, null if unavailable. */
  tags?: string[] | null;
}

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [view, setView] = useState<View>('Counter');
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [changes, setChanges] = useState(0);
  const [pair, setPair] = useState<[string?, string?]>([]);
  const now = useNow();

  const fleetId = session?.fleet ?? deployment.record.fleet;
  const loaded = useFleet(fleetId);
  const fleet = loaded.data;
  const { refresh } = loaded;

  const update = useCallback((next: Session | null) => {
    saveSession(next);
    setSession(next);
  }, []);

  const signerFor = useCallback(
    (shop: Shop): Signer | null => {
      const secret = session?.owners[shop.name];
      if (secret) return keySigner(secret);
      const wallet = session?.wallets[shop.name];
      return wallet ? freighterSigner(wallet) : null;
    },
    [session],
  );
  const author = session?.author ? keySigner(session.author) : null;

  const changed = useCallback(
    (hash: string, title: string) => {
      setNote({ title, hash });
      setChanges((n) => n + 1);
      refresh();
      tagsWritten(chain, hash)
        .then((tags) => setNote((old) => (old?.hash === hash ? { ...old, tags } : old)))
        .catch(() => setNote((old) => (old?.hash === hash ? { ...old, tags: null } : old)));
    },
    [refresh],
  );

  const published = useCallback(
    (hash: string, version: number, title: string) => {
      if (session) update({ ...session, releaseTx: { ...session.releaseTx, [version]: hash } });
      changed(hash, title);
    },
    [session, update, changed],
  );

  async function start() {
    setError(null);
    setNote(null);
    setStep(0);
    try {
      update(await startDemo(setStep));
      setPair([]);
      setView('Counter');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setStep(null);
    }
  }

  // The two tills on the counter: the first two shops unless others were picked.
  const counter = [0, 1].flatMap((side) => {
    const shop = fleet?.shops.find((s) => s.name === pair[side]) ?? fleet?.shops[side];
    return shop ? [shop] : [];
  });
  const untouched = note?.tags
    ? (fleet?.shops ?? []).filter((s) => !note.tags!.includes(s.name)).map((s) => s.name)
    : [];

  return (
    <>
      <header className="top">
        <div>
          <h1>Patch Plan</h1>
          <p>Paid shops get every contract update. Lapsed shops keep the one they have.</p>
        </div>
        <div className="chips">
          <span className="chip">Stellar {chain.network.name}</span>
          <span className="chip" data-testid="period">
            {periodLabel(fleet?.terms.period ?? DEMO_PERIOD)}
          </span>
          <span className="chip">TUSD is a test dollar, worth nothing</span>
        </div>
      </header>

      <main>
        {step !== null ? (
          <section className="panel setup" aria-live="polite">
            <h2>Setting up your own release contract</h2>
            <ol>
              {SETUP_STEPS.map((label, index) => (
                <li
                  key={label}
                  className={index < step ? 'done' : index === step ? 'doing' : 'todo'}
                >
                  {label}
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <>
            <section className="intro">
              {session?.author ? (
                <p>
                  You are Meera and both shop owners, on a release contract of your own.{' '}
                  <button onClick={() => void start()}>Start over</button>
                </p>
              ) : (
                <p>
                  <button className="primary big" onClick={() => void start()}>
                    Start your own demo
                  </button>{' '}
                  About a minute: fresh test keys in this browser, a new release contract, two
                  shops. Until then you are looking at the recorded testnet run, read only.
                </p>
              )}
              <Problem>{error}</Problem>
            </section>

            <nav>
              {VIEWS.map((name) => (
                <button key={name} aria-current={view === name} onClick={() => setView(name)}>
                  {name}
                </button>
              ))}
            </nav>

            {note ? (
              <section className="note" data-testid="note" aria-live="polite">
                <strong>{note.title}</strong> in one transaction <Hash kind="tx" id={note.hash} />.
                {note.tags && note.tags.length > 0 ? (
                  <span data-testid="tags">
                    {' '}
                    Tags it wrote: <b>{note.tags.join(', ')}</b>.
                    {untouched.length ? ` Not touched: ${untouched.join(', ')}.` : ''}
                  </span>
                ) : null}
              </section>
            ) : null}

            {!fleet ? (
              <p className="panel">
                Reading the release contract from {chain.network.name}…
                <Problem>{loaded.error}</Problem>
              </p>
            ) : view === 'Counter' ? (
              <>
                <ReleaseDesk fleet={fleet} author={author} now={now} onPublished={published} />
                <div className="columns">
                  {counter.map((shop, side) => (
                    <div key={shop.name}>
                      {fleet.shops.length > 2 ? (
                        <select
                          className="picker"
                          aria-label={side === 0 ? 'Left till' : 'Right till'}
                          value={shop.name}
                          onChange={(event) => {
                            const next: [string?, string?] = [counter[0]?.name, counter[1]?.name];
                            next[side] = event.target.value;
                            setPair(next);
                          }}
                        >
                          {fleet.shops.map((s) => (
                            <option key={s.name}>{s.name}</option>
                          ))}
                        </select>
                      ) : null}
                      <TillCard
                        fleet={fleet}
                        shop={shop}
                        signer={signerFor(shop)}
                        now={now}
                        changes={changes}
                        onChanged={changed}
                      />
                    </div>
                  ))}
                </div>
              </>
            ) : view === 'Author' ? (
              <AuthorView
                fleet={fleet}
                author={author}
                now={now}
                releaseTx={session ? session.releaseTx : RECORDED_RELEASES}
                onPublished={published}
              />
            ) : (
              <ShopView
                fleet={fleet}
                session={session}
                signerFor={signerFor}
                now={now}
                changes={changes}
                onChanged={changed}
                onSession={update}
              />
            )}
          </>
        )}
      </main>

      <footer>
        Testnet only. The release contract cannot be upgraded, sends each release to every paid shop
        and cannot change its price. Whoever publishes releases controls the code of every
        subscribed till: that is what a shop owner is trusting.
      </footer>
    </>
  );
}
