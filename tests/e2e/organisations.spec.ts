/**
 * Each organisation's website: a visitor, or their assistant after a confirmation, sends its
 * form, and a later correction shows on what was sent. The model is scripted; the runtime,
 * the page actions and the signed feeds are real.
 */
import type { Page } from '@playwright/test';

import { dialog, expect, PUBLISHER, test } from './fixtures.ts';
import { chat, connect, once, say, scriptModel } from './model.ts';

const sent = (page: Page) => page.getByTestId('sent');
const nextWeek = (page: Page) => page.getByLabel('Demo: show this page one week later').check();

/** The panel is closed on an organisation's page until it is asked for. */
async function openAssistant(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Ask us' }).click();
  await connect(page);
}

async function fillApplication(page: Page, day = '2027-03-19') {
  await page.getByLabel('Your first name').fill('Sam');
  await page.getByLabel('What would help most').selectOption('Meals delivered');
  await page.getByLabel('Day you will bring your documents').fill(day);
  await page.getByRole('button', { name: 'Send application' }).click();
}

test('an application sent in time is flagged when the deadline moves', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await fillApplication(page);
  await expect(page.getByRole('status').filter({ hasText: 'HS-1' })).toBeVisible();
  await expect(sent(page)).toContainText('Received');

  await nextWeek(page);
  await expect(page.getByTestId('headline')).toContainText('5 March 2027');
  await expect(page.getByTestId('slip')).toContainText('26 March 2027');
  await expect(sent(page)).toContainText('Needs a new day');

  await sent(page).getByRole('button', { name: 'Choose a new day' }).click();
  const day = page.getByLabel('Day you will bring your documents');
  await expect(day).toBeFocused();
  await day.fill('2027-03-04');
  await page.getByRole('button', { name: 'Send application' }).click();
  // The new one takes the old one's place.
  await expect(sent(page)).toHaveCount(1);
  await expect(sent(page)).toContainText('HS-2');
  await expect(sent(page)).not.toContainText('Needs a new day');
});

test('an empty or late form says what is wrong and sends nothing', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText('Enter your first name.')).toBeVisible();
  await expect(page.getByLabel('Your first name')).toBeFocused();

  await fillApplication(page, '2027-04-02');
  await expect(page.getByText('Applications close on 26 Mar 2027.')).toBeVisible();
  await expect(sent(page)).toHaveCount(0);
});

test('a ride follows the notice period in force, and can be cancelled', async ({ page }) => {
  await page.goto(PUBLISHER.transit);
  await nextWeek(page);
  await expect(page.getByTestId('headline')).toContainText('3 days');
  await page.getByLabel("Rider's first name").fill('Sam');
  await page.getByLabel('Pick-up address').fill('12 Mill Lane');
  await page.getByLabel('Going to').selectOption('Cedar Grove Family Clinic');
  await page.getByLabel('Pick-up time').selectOption('09:00');
  // Two days ahead of 27 December was enough before the correction.
  await page.getByLabel('Day of the ride').fill('2026-12-29');
  await page.getByRole('button', { name: 'Book this ride' }).click();
  await expect(page.getByText('The earliest day is 30 Dec 2026.')).toBeVisible();

  await page.getByLabel('Day of the ride').fill('2026-12-30');
  await page.getByRole('button', { name: 'Book this ride' }).click();
  await expect(sent(page)).toContainText('DR-1');
  await sent(page).getByRole('button', { name: 'Cancel' }).click();
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(sent(page)).toHaveCount(1);
  await sent(page).getByRole('button', { name: 'Cancel' }).click();
  await dialog(page).getByRole('button', { name: 'Cancel it' }).click();
  await expect(sent(page)).toHaveCount(0);
});

test('the clinic asks for what its notice lists', async ({ page }) => {
  await page.goto(PUBLISHER.clinic);
  await page.getByLabel("Patient's first name").fill('Sam');
  await page.getByLabel('Reason for the visit').selectOption('Check-up');
  await page.getByLabel('Preferred day').fill('2027-02-15');
  await page.getByLabel('Time of day').selectOption('Morning');
  await page.getByLabel('Photo ID').check();
  await page.getByRole('button', { name: 'Request appointment' }).click();
  await expect(sent(page)).toContainText('Still to bring');
  await expect(sent(page)).toContainText('Insurance card, Medication list');
});

test('the assistant asks before it fills the form, and filling sends nothing', async ({ page }) => {
  await scriptModel(
    page,
    once('website_fill_application', { firstName: 'Sam', help: 'Meals delivered' }, 'Which day?'),
  );
  await openAssistant(page, PUBLISHER.benefits);
  await say(page, 'Start an application for Sam, for meals');
  await expect(dialog(page)).toContainText('Fill in this form?');
  await expect(dialog(page)).toContainText('The application form on this page');
  await expect(dialog(page)).toContainText('Meals delivered');
  await dialog(page).getByRole('button', { name: "Don't fill it" }).click();
  await expect(chat(page)).toContainText('Which day?');
  await expect(page.getByLabel('Your first name')).toHaveValue('');

  await say(page, 'Yes, fill it in');
  await dialog(page).getByRole('button', { name: 'Fill it in' }).click();
  await expect(page.getByLabel('Your first name')).toHaveValue('Sam');
  await expect(page.getByLabel('What would help most')).toHaveValue('Meals delivered');
  await expect(sent(page)).toHaveCount(0);
});

const application = { firstName: 'Sam', help: 'Meals delivered', handInDate: '2027-02-15' };

test('sending asks first with the values shown, and no means no', async ({ page }) => {
  const turns = await scriptModel(page, once('website_submit_application', application, 'Done.'));
  await openAssistant(page, PUBLISHER.benefits);

  await say(page, 'Send my application');
  await expect(dialog(page)).toContainText('Send this application?');
  await expect(dialog(page)).toContainText('Sam');
  await expect(dialog(page)).toContainText('15 Feb 2027');
  await expect(dialog(page)).toContainText('close on 26 March 2027');
  await dialog(page).getByRole('button', { name: "Don't send it" }).click();
  await expect(chat(page)).toContainText('Done.');
  await expect(sent(page)).toHaveCount(0);

  await say(page, 'Send it after all');
  await dialog(page).getByRole('button', { name: 'Send application' }).click();
  await expect(sent(page)).toContainText('HS-1');
  await expect.poll(() => turns.at(-1)?.toolResult).toContain('succeeded');
});

test('the assistant is told why a late application cannot go, and nobody is asked', async ({ page }) => {
  const turns = await scriptModel(
    page,
    once('website_submit_application', { ...application, handInDate: '2027-04-02' }, 'It is too late.'),
  );
  await openAssistant(page, PUBLISHER.benefits);
  await say(page, 'Send my application for April');
  await expect(chat(page)).toContainText('It is too late.');
  expect(turns.at(-1)?.toolResult).toContain('Applications close on 26 Mar 2027.');
  await expect(dialog(page)).toHaveCount(0);
  await expect(sent(page)).toHaveCount(0);
});

for (const [name, url, tool, args, yes, reference] of [
  [
    'clinic',
    PUBLISHER.clinic,
    'website_request_appointment',
    { firstName: 'Sam', reason: 'Check-up', date: '2027-02-15', time: 'Morning', bring: ['photo id'] },
    'Request appointment',
    'CG-1',
  ],
  [
    'transit',
    PUBLISHER.transit,
    'website_book_ride',
    {
      firstName: 'Sam',
      pickup: '12 Mill Lane',
      destination: 'Cedar Grove Family Clinic',
      time: '09:00',
      date: '2027-02-15',
    },
    'Book this ride',
    'DR-1',
  ],
] as const) {
  test(`the ${name} assistant sends its form after a yes`, async ({ page }) => {
    await scriptModel(page, once(tool, args, 'Done.'));
    await openAssistant(page, url);
    await say(page, 'Please do it');
    await dialog(page).getByRole('button', { name: yes }).click();
    await expect(sent(page)).toContainText(reference);
  });
}

test.describe('watching a date on the desk', () => {
  async function watch(page: Page): Promise<Page> {
    await page.goto(PUBLISHER.benefits);
    await fillApplication(page);
    const opened = page.context().waitForEvent('page');
    await sent(page).getByRole('link', { name: 'Watch this date in Errata' }).click();
    return opened;
  }

  test('adds nothing until the visitor agrees', async ({ page }) => {
    const desk = await watch(page);
    await expect(dialog(desk)).toContainText('Add this to your plan?');
    await expect(dialog(desk)).toContainText('Bring my home support documents');
    await dialog(desk).getByRole('button', { name: 'Not now' }).click();
    await expect(desk.getByTestId('step')).toHaveCount(0);
    // The link is used up, so a reload does not ask again.
    await desk.reload();
    await expect(desk.getByRole('button', { name: 'Start the 1-minute demo' })).toBeVisible();
    await expect(dialog(desk)).toHaveCount(0);
  });

  test('adds the step, and the desk then reports the correction', async ({ page }) => {
    const desk = await watch(page);
    await dialog(desk).getByRole('button', { name: 'Add to my plan' }).click();
    await expect(desk.getByTestId('step')).toContainText('Bring my home support documents');
    await desk.getByRole('button', { name: 'Jump one week ahead' }).click();
    await desk.getByRole('button', { name: 'Check for corrections' }).click();
    await dialog(desk).getByRole('button', { name: 'Allow once' }).click();
    await expect(desk.getByTestId('summary')).toHaveText('1 of 1 step must be redone.');
  });

  test('refuses a link it cannot use', async ({ page }) => {
    await page.goto('/#watch=%7B%22publisher%22%3A%22elsewhere%22%7D');
    await expect(page.getByText('That link could not be used.')).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });
});

test.describe('a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('shows every organisation with nothing wider than the screen', async ({ page }) => {
    for (const url of Object.values(PUBLISHER)) {
      await page.goto(url);
      await expect(page.getByTestId('verified')).toBeVisible();
      await expect(page.locator('#assistant-status')).not.toContainText('Connecting');
      await nextWeek(page);
      await expect(page.getByTestId('verified')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
  });
});
