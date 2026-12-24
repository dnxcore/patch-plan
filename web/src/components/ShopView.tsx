import { Keypair } from '@stellar/stellar-sdk';
import { useState } from 'react';
import * as actions from '../chain/actions.ts';
import { tokenBalance, type Fleet, type Shop } from '../chain/fleet.ts';
import { keySigner, type Signer } from '../chain/signer.ts';
import { chain, deployment } from '../config.ts';
import { formatMoney, isValidName, periodLabel } from '../model.ts';
import type { Session } from '../session.ts';
import { connectFreighter, freighterSigner } from '../wallet.ts';
import { Problem } from './bits.tsx';
import { TillCard } from './TillCard.tsx';

interface Props {
  fleet: Fleet;
  session: Session | null;
  signerFor: (shop: Shop) => Signer | null;
  now: number;
  changes: number;
  onChanged: (hash: string, title: string) => void;
  onSession: (session: Session) => void;
}

export function ShopView({ fleet, session, signerFor, now, changes, onChanged, onSession }: Props) {
  const mine = fleet.shops.filter((shop) => signerFor(shop));
  const [chosen, setChosen] = useState<string | null>(null);
  const shop = fleet.shops.find((s) => s.name === chosen) ?? mine[0] ?? fleet.shops[0];

  const [name, setName] = useState('');
  const [months, setMonths] = useState(3);
  const [wallet, setWallet] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cost = fleet.terms.price * BigInt(months);

  async function connect() {
    setError(null);
    try {
      setWallet(await connectFreighter());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  async function addShop() {
    setError(null);
    try {
      let signer: Signer;
      let secret: string | null = null;
      if (wallet) {
        signer = freighterSigner(wallet);
      } else {
        const pair = Keypair.random();
        secret = pair.secret();
        signer = keySigner(secret);
      }
      if (!(await chain.exists(signer.publicKey))) {
        setBusy('Creating the owner’s test account');
        await chain.fund(signer.publicKey);
      }
      if ((await tokenBalance(chain, fleet.terms.token, signer.publicKey)) < cost) {
        if (fleet.terms.token !== deployment.token.contract) {
          throw new Error('This account does not hold enough of the token.');
        }
        setBusy('Getting TUSD, the test dollar');
        await actions.claim(chain, signer, deployment.faucet);
      }
      setBusy('Paying and deploying the till');
      const { hash } = await actions.openShop(chain, signer, fleet.id, name, months);
      const base: Session = session ?? {
        fleet: fleet.id,
        author: '',
        owners: {},
        wallets: {},
        releaseTx: {},
      };
      onSession(
        secret
          ? { ...base, owners: { ...base.owners, [name]: secret } }
          : { ...base, wallets: { ...base.wallets, [name]: wallet! } },
      );
      setChosen(name);
      onChanged(hash, `${name} added`);
      setName('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  const taken = fleet.shops.some((s) => s.name === name);

  return (
    <div className="columns">
      <div>
        <label className="picker">
          Your shop{' '}
          <select value={shop?.name ?? ''} onChange={(event) => setChosen(event.target.value)}>
            {fleet.shops.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
                {signerFor(s) ? '' : ' (read only)'}
              </option>
            ))}
          </select>
        </label>
        {shop ? (
          <TillCard
            key={shop.name}
            fleet={fleet}
            shop={shop}
            signer={signerFor(shop)}
            now={now}
            changes={changes}
            onChanged={onChanged}
          />
        ) : (
          <p>No shops yet.</p>
        )}
      </div>

      <section className="panel">
        <h2>Add a shop</h2>
        <p>
          You pay for the first months and get a till of your own, running release{' '}
          {fleet.releases.length}.
        </p>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void addShop();
          }}
        >
          <input
            aria-label="Shop name"
            placeholder="Shop name, e.g. flower-cart"
            maxLength={32}
            value={name}
            onChange={(event) => setName(event.target.value.toLowerCase().replace(/\s+/g, '-'))}
          />
          <label>
            Months to pay now{' '}
            <select value={months} onChange={(event) => setMonths(Number(event.target.value))}>
              {[1, 3, 12, 24].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            {formatMoney(cost)} TUSD · {periodLabel(fleet.terms.period)}
          </p>
          <button
            type="submit"
            className="primary"
            disabled={!isValidName(name) || taken || !!busy}
          >
            {busy ? `${busy}…` : 'Pay and open the shop'}
          </button>
          {taken ? <p className="problem">That name is taken.</p> : null}
        </form>
        <p className="muted">
          {wallet ? (
            <>
              Signing with Freighter, {wallet.slice(0, 6)}….{' '}
              <button className="link" onClick={() => setWallet(null)}>
                Use a test key instead
              </button>
            </>
          ) : (
            <>
              The owner’s key is a test key made in this browser.{' '}
              <button className="link" onClick={() => void connect()}>
                Connect Freighter instead
              </button>
            </>
          )}
        </p>
        <Problem>{error}</Problem>
      </section>
    </div>
  );
}
