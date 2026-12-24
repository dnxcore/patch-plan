import { useEffect, useRef, useState } from 'react';
import * as actions from '../chain/actions.ts';
import type { Fleet, Shop } from '../chain/fleet.ts';
import type { Signer } from '../chain/signer.ts';
import { chain } from '../config.ts';
import { useTill } from '../hooks.ts';
import { duration, formatMoney, isPaid, parseMoney, releaseOfCode } from '../model.ts';
import { Hash, Problem } from './bits.tsx';

const PRODUCTS = [
  { name: 'Coffee', price: '3.00' },
  { name: 'Sandwich', price: '6.50' },
  { name: 'Notebook', price: '9.00' },
];
const DISCOUNT = 10;

interface Props {
  fleet: Fleet;
  shop: Shop;
  /** Null when this browser does not hold the shop's key. */
  signer: Signer | null;
  now: number;
  /** Bumped by the parent when something happened that this card should show at once. */
  changes: number;
  onChanged: (hash: string, title: string) => void;
}

export function TillCard({ fleet, shop, signer, now, changes, onChanged }: Props) {
  const till = useTill(shop, fleet.terms.token);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discount, setDiscount] = useState(false);
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState(1);
  const [leaving, setLeaving] = useState(false);

  const { refresh } = till;
  useEffect(() => refresh(), [changes, refresh]);

  // Draw the eye to a till whose code just changed.
  const seenCode = useRef<string | null>(null);
  const [flash, setFlash] = useState(false);
  const hash = till.data?.code.hash;
  useEffect(() => {
    if (!hash) return;
    if (seenCode.current && seenCode.current !== hash) {
      setFlash(true);
      const timer = setTimeout(() => setFlash(false), 4000);
      seenCode.current = hash;
      return () => clearTimeout(timer);
    }
    seenCode.current = hash;
  }, [hash]);

  const paid = isPaid(shop, now);
  const latest = fleet.releases.length;
  const hasDiscountKey = till.data?.functions.includes('discount_sale') ?? false;
  const running = till.data ? releaseOfCode(fleet.releases, till.data.code.hash) : null;

  async function run(label: string, send: () => Promise<{ hash: string }>) {
    setBusy(label);
    setError(null);
    try {
      const { hash } = await send();
      till.refresh();
      onChanged(hash, `${shop.name}: ${label}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  function ring(value: bigint) {
    if (!signer) return;
    const reduced = discount && hasDiscountKey;
    void run(reduced ? `sale with ${DISCOUNT}% off` : 'sale', () =>
      reduced
        ? actions.discountSale(chain, signer, shop.till, value, DISCOUNT)
        : actions.sell(chain, signer, shop.till, value),
    ).then(() => setDiscount(false));
  }

  const custom = parseMoney(amount);
  const locked = !signer || busy !== null || !till.data;

  return (
    <section className={`till${flash ? ' flash' : ''}`} data-testid={`till-${shop.name}`}>
      <header>
        <h3>{shop.name}</h3>
        {shop.left ? (
          <span className="badge gone">Left the service</span>
        ) : paid ? (
          <span className="badge paid">Paid · {duration(shop.paidUntil - now)} left</span>
        ) : (
          <span className="badge lapsed">Lapsed</span>
        )}
      </header>

      <dl className="facts">
        <dt>Release</dt>
        <dd>
          <strong data-testid="version">{running ?? '…'}</strong>
          {!shop.left && running !== null && running < latest ? (
            <span className="muted"> · newest is {latest}</span>
          ) : null}
        </dd>
        <dt>Live code hash</dt>
        <dd>
          {till.data ? (
            <>
              <span data-testid="code-hash">
                <Hash kind="code" id={till.data.code.hash} />
              </span>
              <span className="muted">
                {' '}
                {till.data.code.tag
                  ? `read from the ledger, tag “${till.data.code.tag}”`
                  : 'read from the ledger, no tag: fixed for good'}
              </span>
            </>
          ) : (
            '…'
          )}
        </dd>
        <dt>Paid until</dt>
        <dd data-testid="paid-until">{new Date(shop.paidUntil * 1000).toLocaleString('en-GB')}</dd>
        <dt>Till contract</dt>
        <dd>
          <Hash kind="contract" id={shop.till} />
        </dd>
      </dl>

      <div className="pad">
        <div className="keys">
          {PRODUCTS.map((product) => (
            <button
              key={product.name}
              disabled={locked}
              onClick={() => ring(parseMoney(product.price)!)}
            >
              {product.name}
              <small>{product.price}</small>
            </button>
          ))}
          {hasDiscountKey ? (
            <button
              className="discount"
              aria-pressed={discount}
              disabled={locked}
              onClick={() => setDiscount(!discount)}
            >
              −{DISCOUNT}%<small>{discount ? 'on: next sale' : 'discount'}</small>
            </button>
          ) : (
            <span className="no-key">{till.data ? 'No discount key in this code' : '…'}</span>
          )}
        </div>
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            if (custom !== null) ring(custom);
            setAmount('');
          }}
        >
          <input
            aria-label={`Amount for ${shop.name}`}
            inputMode="decimal"
            placeholder="Other amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <button type="submit" disabled={locked || custom === null}>
            Ring up
          </button>
        </form>
        <p className="book" data-testid="book">
          {till.data ? (
            <>
              {till.data.book.sales} sale{till.data.book.sales === 1 ? '' : 's'} · total{' '}
              <strong>{formatMoney(till.data.book.total)}</strong> · last{' '}
              {formatMoney(till.data.book.last)}
            </>
          ) : (
            'Reading the till…'
          )}
        </p>
      </div>

      {shop.left ? (
        <p className="muted">
          This till stopped following its tag. No release, not even a security fix, can change it.
        </p>
      ) : (
        <div className="subscription">
          <div className="row">
            <select
              aria-label={`Months for ${shop.name}`}
              value={months}
              onChange={(event) => setMonths(Number(event.target.value))}
            >
              {[1, 3, 12].map((n) => (
                <option key={n} value={n}>
                  {n} month{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
            <button
              className={paid ? '' : 'primary'}
              disabled={!signer || busy !== null}
              onClick={() =>
                signer &&
                void run('renewed', () =>
                  actions.renew(chain, signer, fleet.id, shop.name, months, latest),
                )
              }
            >
              {paid ? 'Extend' : 'Renew'} · {formatMoney(fleet.terms.price * BigInt(months))} TUSD →
              release {latest}
            </button>
          </div>
          <p className="muted">
            {till.data ? `Wallet: ${formatMoney(till.data.balance)} TUSD. ` : ''}
            The payment and the move to release {latest} are one transaction.
          </p>
          {signer ? (
            leaving ? (
              <p className="confirm">
                Keep release {running} forever and receive nothing more, security fixes included?{' '}
                <button
                  disabled={busy !== null}
                  onClick={() => {
                    setLeaving(false);
                    void run('left the service', () => actions.leave(chain, signer, shop.till));
                  }}
                >
                  Yes, leave
                </button>{' '}
                <button onClick={() => setLeaving(false)}>Stay</button>
              </p>
            ) : (
              <button className="link" onClick={() => setLeaving(true)}>
                Leave the service and keep this code…
              </button>
            )
          ) : null}
        </div>
      )}

      {busy ? <p className="busy">Sending: {busy}…</p> : null}
      {!signer ? (
        <p className="muted">Read only: this browser does not hold this shop’s key.</p>
      ) : null}
      <Problem>{error ?? till.error}</Problem>
    </section>
  );
}
