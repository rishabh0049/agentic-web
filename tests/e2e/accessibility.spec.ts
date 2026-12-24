import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { dialog, expect, PUBLISHER, startDemo, test, weekLater } from './fixtures.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Scans our own markup. The assistant panel comes from the official runtime, which this
 * project uses unchanged.
 */
async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).exclude('#agent-app').analyze();
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('desk: start, consent question and results', async ({ page }) => {
      await page.goto('/');
      expect(await violations(page)).toEqual([]);
      await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
      await expect(dialog(page)).toBeVisible();
      expect(await violations(page)).toEqual([]);
      await dialog(page).getByRole('button', { name: 'Allow once' }).click();
      await weekLater(page);
      await dialog(page).getByRole('button', { name: 'Allow once' }).click();
      await expect(page.getByTestId('summary')).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('publisher page', async ({ page }) => {
      await page.goto(PUBLISHER.benefits);
      await expect(page.getByTestId('verified')).toBeVisible();
      await page.getByLabel('Demo: show this page one week later').check();
      await expect(page.getByTestId('correction')).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });
  });
}

test('the desk with an open update form', async ({ page }) => {
  await startDemo(page);
  await weekLater(page);
  await page.getByRole('button', { name: 'Update my plan' }).click();
  expect(await violations(page)).toEqual([]);
});
