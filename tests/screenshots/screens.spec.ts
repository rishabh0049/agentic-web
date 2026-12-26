/** Regenerates docs/images, so that the guide never shows a page that no longer exists. */
import type { Page } from '@playwright/test';

import { dialog, expect, PUBLISHER, startDemo, steps, test, weekLater } from '../e2e/fixtures.ts';
import { chat, connect, once, say, scriptModel } from '../e2e/model.ts';

const image = (name: string) => `docs/images/${name}.png`;

/** The assistant loads after the page; a deployed site takes a moment longer. */
const assistantReady = (page: Page) =>
  expect(page.locator('#assistant-status')).not.toContainText('Connecting');

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });

test.beforeEach(async ({ page }) => {
  // The same date in every run, so that the images only change when the pages do.
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
});

test('the walkthrough', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start the 1-minute demo' })).toBeVisible();
  await assistantReady(page);
  await page.screenshot({ animations: 'disabled', path: image('start') });

  await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
  await expect(dialog(page)).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: image('consent') });
  await dialog(page).getByRole('button', { name: 'Allow for this visit' }).click();
  await expect(steps(page)).toHaveCount(3);
  await page.screenshot({ animations: 'disabled', path: image('planned') });

  await weekLater(page);
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check for corrections' })).toBeEnabled();
  await page.screenshot({ animations: 'disabled', path: image('desk') });

  await steps(page).first().getByRole('button', { name: 'Update my plan' }).click();
  await steps(page)
    .first()
    .screenshot({ animations: 'disabled', path: image('update') });

  await page.getByRole('button', { name: 'Read the forged file' }).click();
  await expect(page.getByTestId('forge-result')).toContainText('Refused');
  await page
    .locator('section[aria-labelledby="forge-title"]')
    .screenshot({ animations: 'disabled', path: image('forged') });

  await page.getByRole('button', { name: 'Read its notices' }).click();
  await expect(page.getByRole('button', { name: /^Plan around:/ }).first()).toBeVisible();
  await page
    .locator('section[aria-labelledby="own-title"]')
    .screenshot({ animations: 'disabled', path: image('add-own') });
});

test('an organisation website, and a correction to what was sent', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await expect(page.getByTestId('verified')).toBeVisible();
  await assistantReady(page);
  await page.screenshot({ animations: 'disabled', path: image('publisher') });

  await page.getByLabel('Your first name').fill('Sam');
  await page.getByLabel('What would help most').selectOption('Meals delivered');
  await page.getByLabel('Day you will bring your documents').fill('2027-03-19');
  await page.getByRole('button', { name: 'Send application' }).click();
  await page.getByLabel('Demo: show this page one week later').check();
  await expect(page.getByTestId('sent')).toContainText('Needs a new day');
  await page.locator('#request').screenshot({ animations: 'disabled', path: image('corrected') });

  const href = await page.getByRole('link', { name: 'Watch this date in Errata' }).getAttribute('href');
  await page.goto(href ?? '/');
  await expect(dialog(page)).toBeVisible();
  await assistantReady(page);
  await page.screenshot({ animations: 'disabled', path: image('watch') });
});

test('the other two organisations', async ({ page }) => {
  for (const [name, url] of [
    ['clinic', PUBLISHER.clinic],
    ['transit', PUBLISHER.transit],
  ] as const) {
    await page.goto(url);
    await expect(page.getByTestId('verified')).toBeVisible();
    await assistantReady(page);
    await page.screenshot({ animations: 'disabled', path: image(name) });
  }
});

test('the assistant asking before it sends', async ({ page }) => {
  await scriptModel(
    page,
    once(
      'website_book_ride',
      {
        firstName: 'Sam',
        pickup: '12 Mill Lane',
        destination: 'Cedar Grove Family Clinic',
        time: '09:00',
        date: '2027-02-15',
      },
      'Booked. Your reference is **DR-1**.',
    ),
  );
  await page.goto(PUBLISHER.transit);
  await page.getByRole('button', { name: 'Ask us' }).click();
  await connect(page);
  await say(page, 'Book a ride to the clinic for Sam on 15 February at 09:00, from 12 Mill Lane.');
  await expect(dialog(page)).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: image('ask-send') });
  await dialog(page).getByRole('button', { name: 'Book this ride' }).click();
  await expect(chat(page)).toContainText('DR-1');
  await expect(page.getByTestId('sent')).toBeInViewport();
  await page.screenshot({ animations: 'disabled', path: image('booked') });
});

test('ways to hear about a change', async ({ page }) => {
  await startDemo(page);
  await page
    .locator('section[aria-labelledby="informed-title"]')
    .screenshot({ animations: 'disabled', path: image('informed') });
});

test('publishing from the browser', async ({ page }) => {
  await page.goto('/publish.html');
  await page.getByLabel('Organisation name').fill('County Aging Office');
  await page.getByRole('button', { name: 'Create my signing key' }).click();
  await page.getByLabel('Title').fill('Fuel help closing date');
  await page.getByLabel('What it says').fill('Applications close on 30 April 2027.');
  await page.getByLabel('Closing date', { exact: true }).fill('2027-04-30');
  await page.getByRole('button', { name: 'Sign and add' }).click();
  await expect(page.getByTestId('own-notice')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.screenshot({ animations: 'disabled', path: image('publish') });
});

test('the assistant asking for a date in a form', async ({ page }) => {
  await scriptModel(page, (turn) =>
    turn.toolResult === null
      ? {
          tool: 'render_cruse',
          args: {
            presentation: {
              version: 1,
              components: [
                {
                  id: 'plan',
                  kind: 'form',
                  title: 'Send the home support application',
                  schema: {
                    type: 'object',
                    properties: { actOn: { type: 'string', format: 'date', title: 'Date you will act' } },
                    required: ['actOn'],
                  },
                  submitLabel: 'Use this date',
                },
              ],
            },
          },
        }
      : { text: 'The deadline moved to 5 March. Which day will you send it?' },
  );
  await startDemo(page);
  await connect(page);
  await say(page, 'Fix the step that no longer works.');
  await expect(chat(page).getByRole('button', { name: 'Use this date' })).toBeVisible();
  await chat(page).screenshot({ animations: 'disabled', path: image('agent-form') });
});

test('asking another organisation', async ({ page }) => {
  await scriptModel(page, (turn) => {
    if (turn.system.includes('You are the assistant for Wrenfield Aging Services')) {
      return turn.toolResult === null
        ? { tool: 'website_get_notices', args: {} }
        : { text: 'Applications close on 26 March 2027 (notice application-deadline, version 1).' };
    }
    return turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request: 'When do home support applications close?' } }
      : { text: 'Wrenfield Aging Services says applications close on **26 March 2027**.' };
  });
  await startDemo(page);
  await connect(page);
  await say(page, 'Ask Wrenfield when applications close');
  await expect(chat(page)).toContainText('Contact Wrenfield Aging Services on your behalf?');
  await chat(page).screenshot({ animations: 'disabled', path: image('partner-consent') });
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('26 March 2027.');
  await chat(page).screenshot({ animations: 'disabled', path: image('partner-answer') });
});
