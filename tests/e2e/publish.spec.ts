/** Making signed notices in the browser, and reading them back. */
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { dialog, expect, test } from './fixtures.ts';

async function downloaded(page: Page, button: string) {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), buffer: await readFile(await download.path()) };
}

async function addNotice(page: Page, date: string) {
  await page.getByLabel('Title').fill('Fuel help closing date');
  await page.getByLabel('What it says').fill('Applications close on 30 April 2027.');
  await page.getByLabel('Closing date', { exact: true }).fill(date);
  await page.getByRole('button', { name: 'Sign and add' }).click();
}

test('an organisation publishes, corrects, and a reader follows it', async ({ page }) => {
  await page.goto('/publish.html');
  await page.getByLabel('Organisation name').fill('County Aging Office');
  await expect(page.getByLabel('Short name, which never changes')).toHaveValue('county-aging-office');
  await page.getByRole('button', { name: 'Create my signing key' }).click();
  await expect(page.getByText('Download your signing key now')).toBeVisible();
  const key = await downloaded(page, 'Download signing key');
  expect(key.name).toBe('county-aging-office.key.json');

  await addNotice(page, '2027-04-30');
  await expect(page.getByTestId('own-notice')).toContainText('Version 1');
  const first = await downloaded(page, 'Download errata.json');

  await page.getByRole('button', { name: 'Correct: Fuel help closing date' }).click();
  await page.getByLabel('What it says').fill('Applications now close on 2 April 2027.');
  await page.getByLabel('Closing date', { exact: true }).fill('2027-04-02');
  await page.getByLabel('Why it changed').fill('The budget ends early.');
  await page.getByRole('button', { name: 'Sign the correction' }).click();
  await expect(page.getByTestId('own-notice')).toContainText('Version 2');
  const second = await downloaded(page, 'Download errata.json');
  const calendar = await downloaded(page, 'Download errata.ics');
  expect(calendar.buffer.toString()).toContain('DTSTART;VALUE=DATE:20270402');

  // A reader of the first file sees the correction once the second is uploaded.
  let served = first.buffer;
  await page.route('https://county.example/errata.json', (route) =>
    route.fulfill({
      body: served,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  const reader = await page.context().newPage();
  await reader.route('https://county.example/errata.json', (route) =>
    route.fulfill({
      body: served,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await reader.goto('/');
  await reader.getByLabel(/^Follow another site/).fill('https://county.example/');
  await reader.getByRole('button', { name: 'Follow' }).click();
  await dialog(reader).getByRole('button', { name: 'Allow for this visit' }).click();
  await reader.getByRole('button', { name: 'Plan around: Fuel help closing date' }).click();
  await reader.getByLabel('What will you do?').fill('Send the form');
  await reader.getByLabel('Date you will act').fill('2027-04-20');
  await reader.getByRole('button', { name: 'Add to my plan' }).click();
  served = second.buffer;
  await reader.getByRole('button', { name: 'Check for corrections' }).click();
  await expect(reader.getByTestId('summary')).toHaveText('1 of 1 step must be redone.');
  await reader.close();
});

test('saved files open again, and only with their own key', async ({ page, context }) => {
  await page.goto('/publish.html');
  await page.getByLabel('Organisation name').fill('One');
  await page.getByRole('button', { name: 'Create my signing key' }).click();
  const key = await downloaded(page, 'Download signing key');
  await addNotice(page, '2027-04-30');
  const feed = await downloaded(page, 'Download errata.json');

  const other = await context.newPage();
  await other.goto('/publish.html');
  await other.getByLabel('Organisation name').fill('One');
  await other.getByRole('button', { name: 'Create my signing key' }).click();
  const wrong = await downloaded(other, 'Download signing key');

  const open = async (keyFile: Buffer) => {
    const json = { mimeType: 'application/json' };
    await other.goto('/publish.html');
    await other
      .getByLabel('Your errata.json')
      .setInputFiles({ name: 'errata.json', buffer: feed.buffer, ...json });
    await other.getByLabel('Your key file').setInputFiles({ name: 'k.json', buffer: keyFile, ...json });
    await other.getByRole('button', { name: 'Open' }).click();
  };
  await open(wrong.buffer);
  await expect(other.getByText('That key does not belong to this errata.json.')).toBeVisible();
  await open(key.buffer);
  await dialog(other).getByRole('button', { name: 'Yes, it is the live file' }).click();
  await expect(other.getByTestId('own-notice')).toContainText('Fuel help closing date');
  await other.close();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('the publishing page has no accessibility violations', async ({ page }) => {
      const violations = async () => {
        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      };
      await page.goto('/publish.html');
      await expect(page.getByLabel('Organisation name')).toBeVisible();
      expect(await violations()).toEqual([]);
      await page.getByLabel('Organisation name').fill('County');
      await page.getByRole('button', { name: 'Create my signing key' }).click();
      await addNotice(page, '2027-04-30');
      await page.getByRole('button', { name: 'Correct: Fuel help closing date' }).click();
      expect(await violations()).toEqual([]);
    });
  });
}

test('the publishing page fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/publish.html');
  await page.getByLabel('Organisation name').fill('An organisation with a rather long name indeed');
  await page.getByRole('button', { name: 'Create my signing key' }).click();
  await addNotice(page, '2027-04-30');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
