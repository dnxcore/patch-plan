import type { Deployment } from './chain/deployment.ts';
import { NETWORKS, type NetworkName } from './chain/network.ts';
import { Chain } from './chain/client.ts';

const files = import.meta.glob<Deployment>('../../deployments/{testnet,local}.json', {
  eager: true,
  import: 'default',
});

const name = (import.meta.env.VITE_NETWORK as NetworkName | undefined) ?? 'testnet';

const found = files[`../../deployments/${name}.json`];
if (!found) throw new Error(`Nothing deployed on ${name}. Run: npm run deploy -- ${name}`);

export const deployment: Deployment = found;
export const chain = new Chain(NETWORKS[name]);
/** Seconds in one month on the fleets this page creates. */
export const DEMO_PERIOD = Number(import.meta.env.VITE_DEMO_PERIOD ?? 60);

export function explorer(kind: 'tx' | 'contract', id: string): string | null {
  const base = chain.network.explorerUrl;
  return base ? `${base}/${kind}/${id}` : null;
}
