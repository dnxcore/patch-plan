import { defineConfig } from '@playwright/test';

// Real transactions on a real network: testnet by default, or the private one that
// `npm run local -- --no-page` starts (set VITE_NETWORK=local), as CI does.
export default defineConfig({
  testDir: 'tests',
  timeout: 300_000,
  expect: { timeout: 60_000 },
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5614',
    actionTimeout: 60_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite web --port 5614 --strictPort',
    // Short months, so the test does not sit waiting for a shop to lapse.
    env: { VITE_DEMO_PERIOD: '30' },
    url: 'http://localhost:5614',
    reuseExistingServer: false,
  },
});
