// The whole product on your own machine: a private Stellar network in Docker, the contracts and
// the page. Needs Docker, Rust and the Stellar CLI. CI runs the browser tests this way.
//
//   npm run local
//   npm run local -- --no-page    stops after deploying
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { Keypair, rpc } from '@stellar/stellar-sdk';
import { Chain } from '../web/src/chain/client.ts';
import { NETWORKS } from '../web/src/chain/network.ts';

// Protocol 30, the version testnet runs. Pinned so that it cannot change under the tests.
const IMAGE =
  'stellar/quickstart:testing@sha256:ba6e77efbf5fff3496a3498d27ac0008a0bba62b8d6de49c7d9a2b0cc7a669e5';
const CONTAINER = 'patch-plan-network';
const network = NETWORKS.local;

need('docker', ['info'], 'Start Docker first. It runs the private Stellar network.');
need('stellar', ['--version'], 'Install the Stellar CLI 30 first.');

if (!(await isUp())) {
  console.log('Starting a private Stellar network');
  spawnSync('docker', ['rm', '--force', CONTAINER], { stdio: 'ignore' });
  run('docker', [
    'run',
    '--detach',
    '--name',
    CONTAINER,
    '--publish',
    '127.0.0.1:8000:8000',
    IMAGE,
    '--local',
    '--enable',
    'rpc,horizon',
  ]);
  for (let tries = 0; !(await isUp()); tries++) {
    if (tries > 90) stop('The network did not start within 3 minutes. Is port 8000 free?');
    await sleep(2000);
  }
}
run('stellar', ['contract', 'build']);
run(process.execPath, ['scripts/deploy.ts', 'local']);
if (!process.argv.includes('--no-page')) {
  run('npx', ['vite', 'web', '--open'], { VITE_NETWORK: 'local' });
}

/** Up means more than answering: it can also create accounts, which starts last. */
async function isUp(): Promise<boolean> {
  try {
    await new rpc.Server(network.rpcUrl, { allowHttp: true }).getHealth();
    await new Chain(network).fund(Keypair.random().publicKey());
    return true;
  } catch {
    return false;
  }
}

function need(command: string, args: string[], problem: string): void {
  if (spawnSync(command, args, { stdio: 'ignore' }).status !== 0) stop(problem);
}

function run(command: string, args: string[], env: Record<string, string> = {}): void {
  const { status } = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (status !== 0) stop(`"${command} ${args.join(' ')}" failed.`);
}

function stop(problem: string): never {
  console.error(problem);
  process.exit(1);
}
