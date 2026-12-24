import { useEffect, useRef, useState } from 'react';
import * as actions from '../chain/actions.ts';
import { readLiveCode, type Fleet, type LiveCode } from '../chain/fleet.ts';
import type { Signer } from '../chain/signer.ts';
import { chain } from '../config.ts';
import { useBalance } from '../hooks.ts';
import { duration, formatMoney, isPaid, periodLabel } from '../model.ts';
import { Hash, Problem } from './bits.tsx';

interface Props {
  fleet: Fleet;
  author: Signer | null;
  now: number;
  releaseTx: Record<number, string>;
  onPublished: (hash: string, version: number, title: string) => void;
}

export function AuthorView({ fleet, author, now, releaseTx, onPublished }: Props) {
  const balance = useBalance(fleet.terms.token, fleet.terms.author);
  const [live, setLive] = useState<Record<string, LiveCode>>({});
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [security, setSecurity] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A hash read before a release or a departure must not stay on screen after it.
  const state = fleet.shops.map((shop) => `${shop.name}:${shop.version}:${shop.left}`).join();
  const asked = useRef(false);
  useEffect(() => {
    setLive({});
    if (asked.current) void readAll();
  }, [state]);

  async function readAll() {
    asked.current = true;
    setError(null);
    try {
      const entries = await Promise.all(
        fleet.shops.map(async (shop) => [shop.name, await readLiveCode(chain, shop.till)] as const),
      );
      setLive(Object.fromEntries(entries));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  async function publishOwn() {
    if (!author) return;
    setBusy(true);
    setError(null);
    try {
      const sent = await actions.publish(chain, author, fleet.id, code, security, note);
      onPublished(sent.hash, fleet.releases.length + 1, 'Your release is published');
      setCode('');
      setNote('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="panel">
        <h2>Terms, fixed when the contract was created</h2>
        <dl className="facts">
          <dt>Price</dt>
          <dd>{formatMoney(fleet.terms.price)} TUSD a month</dd>
          <dt>Month</dt>
          <dd>{periodLabel(fleet.terms.period)}</dd>
          <dt>Author</dt>
          <dd>
            <Hash kind="code" id={fleet.terms.author} />
            <span className="muted">
              {' '}
              holds {balance.data === undefined ? '…' : formatMoney(balance.data)} TUSD
            </span>
          </dd>
          <dt>Release contract</dt>
          <dd>
            <Hash kind="contract" id={fleet.id} />
          </dd>
        </dl>
      </section>

      <section className="panel">
        <h2>Releases</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>What changed</th>
              <th>Code hash</th>
              <th>Published</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {fleet.releases.map((release) => (
              <tr key={release.version}>
                <td>{release.version}</td>
                <td>
                  {release.note}{' '}
                  {release.security ? <span className="badge lapsed">security</span> : null}
                </td>
                <td>
                  <Hash kind="code" id={release.code} />
                </td>
                <td>{new Date(release.publishedAt * 1000).toLocaleTimeString('en-GB')}</td>
                <td>
                  {releaseTx[release.version] ? (
                    <Hash kind="tx" id={releaseTx[release.version]!} />
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>
          Shops ({fleet.shops.length}){' '}
          <button onClick={() => void readAll()}>Read every till’s code from the ledger</button>
        </h2>
        <table>
          <thead>
            <tr>
              <th>Shop</th>
              <th>Subscription</th>
              <th>Release</th>
              <th>Till</th>
              <th>Live code</th>
            </tr>
          </thead>
          <tbody>
            {fleet.shops.map((shop) => (
              <tr key={shop.name}>
                <td>{shop.name}</td>
                <td>
                  {shop.left
                    ? 'left'
                    : isPaid(shop, now)
                      ? `paid, ${duration(shop.paidUntil - now)} left`
                      : 'lapsed'}
                </td>
                <td>{shop.version}</td>
                <td>
                  <Hash kind="contract" id={shop.till} />
                </td>
                <td>
                  {live[shop.name] ? (
                    <>
                      <Hash kind="code" id={live[shop.name]!.hash} />
                      {live[shop.name]!.tag ? '' : ' (no tag)'}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {author ? (
        <section className="panel">
          <h2>Publish your own build</h2>
          <p className="muted">
            Upload a till with <code>stellar contract upload</code>, then paste the hash it prints.
            It must keep the same stored data and constructor.
          </p>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void publishOwn();
            }}
          >
            <input
              aria-label="Wasm hash"
              placeholder="Wasm hash, 64 hex characters"
              value={code}
              onChange={(event) => setCode(event.target.value.trim().toLowerCase())}
            />
            <input
              aria-label="Release note"
              placeholder="What changed"
              maxLength={80}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <label>
              <input
                type="checkbox"
                checked={security}
                onChange={(event) => setSecurity(event.target.checked)}
              />{' '}
              Security fix: send it to every shop, paid or not
            </label>
            <button type="submit" disabled={busy || !/^[0-9a-f]{64}$/.test(code)}>
              {busy ? 'Publishing…' : 'Publish'}
            </button>
          </form>
        </section>
      ) : null}
      <Problem>{error}</Problem>
    </>
  );
}
