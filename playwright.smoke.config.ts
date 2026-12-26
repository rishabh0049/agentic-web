import { defineConfig } from '@playwright/test';

import { baseUrls } from './scripts/sites.ts';

// Set before anything else is loaded, so that the workers and fixtures see it too.
process.env.SITES = 'production';

export default defineConfig({
  testDir: 'tests/smoke',
  fullyParallel: true,
  retries: 1,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  use: { baseURL: baseUrls('production').desk, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
