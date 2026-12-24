/** Regenerates docs/images, so that the guide never shows a page that no longer exists. */
import { dialog, expect, PUBLISHER, startDemo, steps, test, weekLater } from '../e2e/fixtures.ts';
import { chat, connect, say, scriptModel } from '../e2e/model.ts';

const image = (name: string) => `docs/images/${name}.png`;

test.use({ viewport: { width: 1100, height: 900 }, colorScheme: 'light' });

test.beforeEach(async ({ page }) => {
  // The same date in every run, so that the images only change when the pages do.
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
});

test('the walkthrough', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start the 1-minute demo' })).toBeVisible();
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

test('a publisher page', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await page.getByLabel('Demo: show this page one week later').check();
  await expect(page.getByTestId('correction')).toHaveCount(1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ animations: 'disabled', path: image('publisher') });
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
