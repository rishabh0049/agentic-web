import { dialog, expect, PUBLISHER, startDemo, statuses, steps, test, weekLater } from './fixtures.ts';

test('the demo finds the one step a correction breaks, and it can be fixed', async ({ page }) => {
  await startDemo(page);
  await expect(page.getByTestId('receipt')).toHaveCount(3);
  await weekLater(page);
  await expect(page.getByTestId('summary')).toHaveText('1 of 3 steps must be redone.');
  await expect.poll(() => statuses(page)).toEqual(['action-needed', 'still-ok', 'unchanged']);
  await expect(steps(page).first()).toContainText('5 March 2027');

  await steps(page).first().getByRole('button', { name: 'Update my plan' }).click();
  await expect(page.getByLabel('Date you will act')).toHaveValue('2027-03-05');
  await page.getByRole('button', { name: 'Save my new plan' }).click();
  await expect(page.getByTestId('summary')).toHaveText('Some notices changed, and your plan still works.');
  await expect.poll(() => statuses(page)).toEqual(['unchanged', 'still-ok', 'unchanged']);
});

test('saying no to contact sends nothing', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (/\/errata(\.[a-z-]+)?\.json$/.test(request.url())) outside.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
  await dialog(page).getByRole('button', { name: "Don't allow" }).click();
  await expect(page.getByText('You did not allow contacting')).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
  expect(outside).toEqual([]);
});

test('no publisher is contacted just by opening the page', async ({ page }) => {
  const hosts = new Set<string>();
  page.on('request', (request) => hosts.add(new URL(request.url()).host));
  await page.goto('/');
  await expect(page.locator('#assistant-status')).toContainText('add your AI provider key');
  expect([...hosts]).toEqual(['localhost:4170']);
});

test('the record survives a reload, and reset clears it', async ({ page }) => {
  await startDemo(page);
  await page.reload();
  await expect(steps(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Reset' }).click();
  await dialog(page).getByRole('button', { name: 'Delete and start over' }).click();
  await expect(steps(page)).toHaveCount(0);
  await page.reload();
  await expect(steps(page)).toHaveCount(0);
});

test('a second tab follows changes made in the first', async ({ page, context }) => {
  await startDemo(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(steps(other)).toHaveCount(3);
  await page.getByRole('button', { name: 'Reset' }).click();
  await dialog(page).getByRole('button', { name: 'Delete and start over' }).click();
  await expect(steps(other)).toHaveCount(0);
});

test('a visitor can plan around any notice, then delete everything', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Organisation').selectOption('clinic');
  await page.getByRole('button', { name: 'Read its notices' }).click();
  await dialog(page).getByRole('button', { name: 'Allow for this visit' }).click();
  await page.getByRole('button', { name: 'Plan around: Notice for repeat prescriptions' }).click();
  await page.getByLabel('What will you do?').fill('Ask for the refill');
  await page.getByLabel('Date you will book').fill('2027-02-20');
  await page.getByLabel('Date you need it').fill('2027-02-10');
  await page.getByRole('button', { name: 'Add to my plan' }).click();
  await expect(page.getByText('The booking date cannot be after the date you need it.')).toBeVisible();
  await page.getByLabel('Date you will book').fill('2027-02-01');
  await page.getByRole('button', { name: 'Add to my plan' }).click();
  await expect(steps(page)).toHaveCount(1);

  await page.getByRole('button', { name: 'Delete my record' }).click();
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await expect(steps(page)).toHaveCount(0);
  await expect(page.getByTestId('receipt')).toHaveCount(0);
});

test('the record can be downloaded', async ({ page }) => {
  await startDemo(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my record' }).click();
  expect((await download).suggestedFilename()).toBe('errata-record.json');
});

test('the forged demo file is refused', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Read the forged file' }).click();
  await dialog(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByTestId('forge-result')).toContainText('The signature does not match');
});

test('the whole demo works from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start the 1-minute demo' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('heading')).toBeFocused();
  // A stray Enter on the title must not approve anything.
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(steps(page)).toHaveCount(3);
});

test('escape closes a consent question without allowing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('You did not allow contacting')).toBeVisible();
});

test.describe('when a publisher misbehaves', () => {
  // The two engines word a blocked request differently.
  test.use({ expectedError: /feed refused|Failed to load resource|Cross-Origin Request Blocked/ });

  test('offline is reported as unverifiable, never as unchanged', async ({ page }) => {
    await startDemo(page);
    await page.route(`${PUBLISHER.benefits}errata.week-later.json`, (route) => route.abort());
    await weekLater(page);
    await expect(page.getByTestId('summary')).toBeVisible();
    await expect.poll(() => statuses(page)).toEqual(['unverifiable', 'still-ok', 'unchanged']);
    await expect(page.getByTestId('summary')).toContainText('Do not assume nothing changed');
  });

  test('an older copy served later is refused', async ({ page }) => {
    await startDemo(page);
    await weekLater(page);
    await expect(page.getByTestId('summary')).toBeVisible();
    await page.route(`${PUBLISHER.benefits}errata.week-later.json`, async (route) => {
      const older = await route.fetch({ url: `${PUBLISHER.benefits}errata.json` });
      await route.fulfill({ response: older });
    });
    await page.getByRole('button', { name: 'Check for corrections' }).click();
    await expect(page.getByText('older history').first()).toBeVisible();
    // The correction already seen is not taken back by the older copy.
    await expect(steps(page).first()).toHaveAttribute('data-status', 'action-needed');
    // A step with no known correction cannot be confirmed either way.
    await expect(steps(page).first()).toContainText('older history');
  });
});

test('fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startDemo(page);
  await weekLater(page);
  await expect(page.getByTestId('summary')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test('the demo still tells the same story years from now', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2031-06-01T10:00:00Z'));
  await startDemo(page);
  await weekLater(page);
  await expect.poll(() => statuses(page)).toEqual(['action-needed', 'still-ok', 'unchanged']);
  await steps(page).first().getByRole('button', { name: 'Update my plan' }).click();
  await page.getByRole('button', { name: 'Save my new plan' }).click();
  await expect(steps(page).first()).toHaveAttribute('data-status', 'unchanged');
});

test.describe('following an address that does not answer', () => {
  // The browser itself logs the failed request.
  test.use({ expectedError: /Failed to load resource|nothing\.invalid|fetchJson/i });

  test('the outcome of a button stays in view and the keyboard is not lost', async ({ page }) => {
    await startDemo(page);
    const jump = page.getByRole('button', { name: 'Jump one week ahead' });
    await jump.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('body')).not.toBeFocused();

    await page.locator('input[type="url"]').fill('https://nothing.invalid/');
    await page.getByRole('button', { name: 'Follow', exact: true }).click();
    await dialog(page)
      .getByRole('button', { name: /^Allow/ })
      .first()
      .click();
    await expect(page.locator('.toast .banner')).toBeInViewport();
  });
});

test('long words from elsewhere do not widen a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startDemo(page);
  await steps(page)
    .first()
    .locator('h3')
    .evaluate((node) => (node.textContent = 'x'.repeat(300)));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
