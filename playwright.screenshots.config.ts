import { defineConfig } from '@playwright/test';

import base from './playwright.config.ts';

export default defineConfig({
  ...base,
  testDir: 'tests/screenshots',
  projects: (base.projects ?? []).filter((project) => project.name === 'chromium'),
  workers: 1,
});
