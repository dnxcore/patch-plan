import type { ReactNode } from 'react';
import { explorer } from '../config.ts';
import { shortHash } from '../model.ts';

export function Hash({ kind, id }: { kind: 'tx' | 'contract' | 'code'; id: string }) {
  const url = kind === 'code' ? null : explorer(kind, id);
  const label = shortHash(id);
  return url ? (
    <a className="hash" href={url} target="_blank" rel="noreferrer" title={id}>
      {label}
    </a>
  ) : (
    <span className="hash" title={id}>
      {label}
    </span>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p className="problem" role="alert">
      {children}
    </p>
  ) : null;
}
