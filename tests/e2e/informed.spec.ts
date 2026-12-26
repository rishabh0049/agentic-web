/** Hearing about a change, and keeping a record safe. */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';

import { dialog, expect, PUBLISHER, startDemo, statuses, steps, test, weekLater } from './fixtures.ts';

/** From now on the publishers' live files say what next week's say. */
async function correctPublishers(page: Page): Promise<void> {
  for (const base of Object.values(PUBLISHER)) {
    await page.route(`${base}errata.json`, async (route) => {
      await route.fulfill({ response: await route.fetch({ url: `${base}errata.week-later.json` }) });
    });
  }
}

const automatic = (page: Page) => page.getByLabel('Check for me automatically');

async function downloaded(page: Page, button: string): Promise<{ name: string; text: string }> {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
}

test('once allowed, opening the page is enough to learn of a correction', async ({ page }) => {
  await startDemo(page);
  await automatic(page).click();
  await expect(dialog(page)).toContainText('every half hour');
  await dialog(page).getByRole('button', { name: 'Turn on' }).click();
  await expect(automatic(page)).toBeChecked();

  await correctPublishers(page);
  await page.reload();
  await expect.poll(() => statuses(page)).toEqual(['action-needed', 'still-ok', 'unchanged']);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveTitle(/^\(1\) /);
  await expect(page.getByText('Something in your plan changed.')).toBeVisible();
});

test('without that choice, opening the page contacts nobody', async ({ page }) => {
  await startDemo(page);
  const hosts = new Set<string>();
  page.on('request', (request) => hosts.add(new URL(request.url()).host));
  await page.reload();
  await expect(steps(page)).toHaveCount(3);
  await expect(automatic(page)).not.toBeChecked();
  expect([...hosts]).toEqual(['localhost:4170']);
});

test('the plan can be put in a calendar', async ({ page }) => {
  await startDemo(page);
  const file = await downloaded(page, 'Add to my calendar');
  expect(file.name).toBe('errata-reminders.ics');
  expect(file.text).toContain('BEGIN:VCALENDAR');
  expect(file.text).toContain('RRULE:FREQ=WEEKLY');
  await expect(page.getByRole('link', { name: 'Subscribe to Wrenfield Aging Services' })).toHaveAttribute(
    'href',
    'webcal://127.0.0.1:4171/errata.ics',
  );
});

test('a publisher serves a calendar that other sites and calendar apps can read', async ({ request }) => {
  const response = await request.get(`${PUBLISHER.benefits}errata.week-later.ics`);
  expect(response.headers()['content-type']).toContain('text/calendar');
  expect(response.headers()['access-control-allow-origin']).toBe('*');
  expect(response.headers()['cache-control']).toBe('no-cache');
  expect(await response.text()).toContain('SUMMARY:Changed: ');
});

test('a publisher page leads to the desk without contacting anyone first', async ({ page }) => {
  await page.goto(PUBLISHER.clinic);
  await expect(page.getByRole('link', { name: 'Subscribe in your calendar' })).toHaveAttribute(
    'href',
    'webcal://127.0.0.1:4172/errata.ics',
  );
  await page.getByRole('link', { name: 'Keep an eye on this in Errata' }).click();
  await expect(page.getByLabel('Organisation')).toHaveValue('clinic');
  await expect(page).toHaveURL('http://localhost:4170/');
});

test('a follow link only fills in the address', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://localhost:4170')) outside.push(request.url());
  });
  // Leaving while the assistant is still loading would be reported as its failure.
  const loaded = () => expect(page.locator('#assistant-status')).toContainText('add your AI provider key');
  await page.goto(`/#follow=${encodeURIComponent('https://county.example/aging/')}`);
  await expect(page.getByLabel(/^Follow another site/)).toHaveValue('https://county.example/aging/');
  await loaded();
  await page.goto('about:blank');
  await page.goto(`/#follow=${encodeURIComponent('javascript:alert(1)')}`);
  await expect(page.getByLabel(/^Follow another site/)).toHaveValue('');
  await loaded();
  expect(outside).toEqual([]);
});

test('a record can be restored from the downloaded file', async ({ page }) => {
  await startDemo(page);
  const file = await downloaded(page, 'Download my record');
  await page.getByRole('button', { name: 'Delete my record' }).click();
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await expect(steps(page)).toHaveCount(0);

  const choose = (text: string) =>
    page
      .getByLabel('Record file to restore')
      .setInputFiles({ name: file.name, mimeType: 'application/json', buffer: Buffer.from(text) });
  await choose('{"not":"a record"}');
  await expect(page.getByText('That file is not a record saved by Errata.')).toBeVisible();
  await choose(file.text);
  await dialog(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(steps(page)).toHaveCount(3);
  await expect(page.getByText('Restored 3 steps.')).toBeVisible();
});

test('a removed step can be brought back', async ({ page }) => {
  await startDemo(page);
  await page
    .getByRole('button', { name: /^Remove step:/ })
    .first()
    .click();
  await expect(steps(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(steps(page)).toHaveCount(3);
});

test('a harmless change can be accepted', async ({ page }) => {
  await startDemo(page);
  await weekLater(page);
  await expect.poll(() => statuses(page)).toEqual(['action-needed', 'still-ok', 'unchanged']);
  await page.getByRole('button', { name: /^Got it:/ }).click();
  await expect.poll(() => statuses(page)).toEqual(['action-needed', 'unchanged', 'unchanged']);
});

test('stopping following a site with saved steps asks first', async ({ page }) => {
  await page.route('https://followed.example/errata.json', async (route) => {
    await route.fulfill({ response: await route.fetch({ url: `${PUBLISHER.benefits}errata.json` }) });
  });
  await page.goto('/');
  await page.getByLabel(/^Follow another site/).fill('https://followed.example/');
  await page.getByRole('button', { name: 'Follow' }).click();
  await dialog(page).getByRole('button', { name: 'Allow for this visit' }).click();
  await page.getByRole('button', { name: 'Plan around: Home support application deadline' }).click();
  await page.getByLabel('What will you do?').fill('Apply');
  await page.getByLabel('Date you will act').fill('2027-03-20');
  await page.getByRole('button', { name: 'Add to my plan' }).click();
  await expect(steps(page)).toHaveCount(1);
  // A plan of real organisations has no time jump.
  await expect(page.getByRole('button', { name: 'Jump one week ahead' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Stop following' }).click();
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(steps(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Stop following' }).click();
  await dialog(page).getByRole('button', { name: 'Stop following' }).click();
  await expect(steps(page)).toHaveCount(0);
});
