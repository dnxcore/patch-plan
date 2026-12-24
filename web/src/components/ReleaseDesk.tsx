import { useState } from 'react';
import * as actions from '../chain/actions.ts';
import { NEXT_RELEASES } from '../chain/deployment.ts';
import type { Fleet } from '../chain/fleet.ts';
import type { Signer } from '../chain/signer.ts';
import { chain, deployment } from '../config.ts';
import { preview } from '../model.ts';
import { Problem } from './bits.tsx';

interface Props {
  fleet: Fleet;
  /** Null when this browser is not the author. */
  author: Signer | null;
  now: number;
  onPublished: (hash: string, version: number, title: string) => void;
}

export function ReleaseDesk({ fleet, author, now, onPublished }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = fleet.releases.length;
  const next = NEXT_RELEASES[current - 1];

  async function publish(code: string, security: boolean, note: string) {
    if (!author) return;
    setBusy(true);
    setError(null);
    try {
      const sent = await actions.publish(chain, author, fleet.id, code, security, note);
      onPublished(sent.hash, current + 1, `Release ${current + 1} published`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  const plan = next ? preview(fleet.shops, next.security, now) : null;

  return (
    <section className="desk">
      <div>
        <h2>Meera’s release desk</h2>
        <p>
          Release <strong data-testid="current-release">{current}</strong> is current:{' '}
          {fleet.releases[current - 1]?.note}
        </p>
      </div>
      {next && plan ? (
        <div className="publish">
          <button
            className={next.security ? 'danger' : 'primary'}
            disabled={!author || busy}
            onClick={() => void publish(deployment.wasm[next.build], next.security, next.note)}
          >
            {busy ? 'Publishing…' : `Release version ${current + 1}`}
          </button>
          <p>
            <strong>{next.note}.</strong>{' '}
            {next.security ? 'A security fix goes to every shop, paid or not. ' : ''}
          </p>
          <p data-testid="preview">
            Will move: <b>{plan.moves.join(', ') || 'nobody'}</b> · stays:{' '}
            <b>{plan.stays.join(', ') || 'nobody'}</b>
            {plan.onTheEdge.length ? (
              <span> · {plan.onTheEdge.join(', ')} is lapsing this very second</span>
            ) : null}
          </p>
        </div>
      ) : (
        <p className="muted">
          Both prepared releases are out. The author view publishes any other.
        </p>
      )}
      {!author ? <p className="muted">Read only: this browser is not the author.</p> : null}
      <Problem>{error}</Problem>
    </section>
  );
}
