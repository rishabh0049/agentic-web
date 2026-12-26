import { defineConfig, devices } from '@playwright/test';

import { baseUrls } from './scripts/sites.ts';

const live = process.env.SITES === 'production';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: baseUrls(live ? 'production' : 'local').desk,
    trace: 'retain-on-failure',
    // Entrance animations would otherwise be measured half way through.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
  // Builds and serves the four sites on their own origins, unless the deployed ones are meant.
  webServer: live
    ? []
    : {
        command: 'npm run build && npm start',
        url: 'http://localhost:4170/',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
