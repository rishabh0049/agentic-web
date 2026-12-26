import { expect, test as base, type Page } from '@playwright/test';

import { baseUrls } from '../../scripts/sites.ts';

/** `SITES=production` points the tests that support it at the deployed sites. */
export const SITES = process.env.SITES === 'production' ? 'production' : 'local';
const urls = baseUrls(SITES);
export const PUBLISHER = { benefits: urls.benefits, clinic: urls.clinic, transit: urls.transit };

/** Every test fails on a console error, page error or CSP violation unless it says it expects them. */
export const test = base.extend<{ expectedError: RegExp | null }>({
  // One pattern, not a list: Playwright would read a two-item array as [value, options].
  expectedError: [null, { option: true }],
  page: async ({ page, expectedError }, provide) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    await provide(page);
    expect(problems.filter((p) => !expectedError?.test(p))).toEqual([]);
  },
});

export { expect };

export const dialog = (page: Page) => page.locator('dialog.errata-dialog');
export const steps = (page: Page) => page.getByTestId('step');

export async function startDemo(page: Page, consent = 'Allow for this visit'): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
  await dialog(page).getByRole('button', { name: consent }).click();
  await expect(steps(page)).toHaveCount(3);
}

export async function weekLater(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Jump one week ahead' }).click();
  await page.getByRole('button', { name: 'Check for corrections' }).click();
}

export const statuses = (page: Page) =>
  steps(page).evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.status));
