/** The theme switch, and the assistant beside the plan. */
import { expect, PUBLISHER, startDemo, test } from './fixtures.ts';

test.describe('theme', () => {
  test.use({ colorScheme: 'light' });

  test('follows the device until chosen, then remembers the choice', async ({ page }) => {
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.goto('/');
    const light = await background();
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await background()).not.toBe(light);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    expect(await background()).toBe(light);
  });

  test('is offered on the other pages too', async ({ page }) => {
    for (const url of ['/publish.html', PUBLISHER.clinic]) {
      await page.goto(url);
      await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible();
    }
  });
});

test.describe('a wide screen', () => {
  test.use({ viewport: { width: 1440, height: 850 } });

  test('keeps the assistant beside everything, never over it', async ({ page }) => {
    await startDemo(page);
    const panel = page.locator('#assistant');
    const plan = page.getByTestId('step').first();
    await plan.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 600);
    await expect(panel).toBeInViewport();
    // Down to the last section: the page makes room for the panel.
    await page.locator('#publishers').scrollIntoViewIfNeeded();
    const beside = await panel.boundingBox();
    for (const part of [plan, page.locator('#publishers'), page.locator('#how')]) {
      const box = await part.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(beside!.x);
    }
  });

  test('lines the top bar up with the content, panel open or closed', async ({ page }) => {
    await page.goto('/');
    const left = async (selector: string) => (await page.locator(selector).boundingBox())!.x;
    const lined = async () => Math.abs((await left('header.site .logo')) - (await left('#app h1')));
    await expect.poll(lined).toBeLessThan(1);
    await page.getByRole('button', { name: 'Close the assistant' }).click();
    await expect.poll(lined).toBeLessThan(1);
  });

  test('closes, stays closed after a reload, and opens again', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Close the assistant' }).click();
    await expect(page.locator('#assistant')).toBeHidden();
    await page.reload();
    await expect(page.locator('#assistant')).toBeHidden();
    await page.getByRole('button', { name: 'Ask the assistant' }).click();
    await expect(page.locator('#assistant')).toBeVisible();
  });

  test('a suggestion without a key leads to where the key goes', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Fix the broken step' }).click();
    await expect(page.locator('#ns-key')).toBeFocused();
  });
});

test.describe('a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('stacks everything with nothing wider than the screen', async ({ page }) => {
    await startDemo(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test('opens the assistant as a full screen, and Escape closes it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#assistant')).toBeHidden();
    await page.getByRole('button', { name: 'Ask the assistant' }).click();
    await expect(page.locator('#assistant')).toBeInViewport();
    await expect(page.locator('main')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(page.locator('#assistant')).toBeHidden();
    await expect(page.locator('main')).not.toHaveAttribute('inert', '');
  });
});
