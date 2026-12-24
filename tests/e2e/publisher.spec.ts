import { expect, PUBLISHER, test } from './fixtures.ts';

test('each publisher verifies and shows its own notices', async ({ page }) => {
  // Leaving a page while its assistant is still loading logs an error.
  const settled = () => expect(page.locator('#assistant-status')).not.toContainText('Connecting');
  for (const url of Object.values(PUBLISHER)) {
    await page.goto(url);
    await expect(page.getByTestId('verified')).toBeVisible();
    await expect(page.getByTestId('notice')).toHaveCount(2);
    await settled();
  }
});

test('the corrections log appears in the demo week', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await expect(page.getByText('Nothing has been corrected.')).toBeVisible();
  await page.getByLabel('Demo: show this page one week later').check();
  await expect(page.getByTestId('correction')).toContainText('5 March 2027');
});

test.describe('tampering', () => {
  test.use({ expectedError: /Failed to load resource/ });

  test('shows no notices at all rather than unverified ones', async ({ page }) => {
    await page.route(`${PUBLISHER.benefits}errata.json`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('26 March', '26 April') });
    });
    await page.goto(PUBLISHER.benefits);
    await expect(page.getByRole('alert')).toContainText('could not be verified');
    await expect(page.getByTestId('notice')).toHaveCount(0);
  });
});

test('public files can be read by other sites, pages cannot be framed', async ({ request }) => {
  const manifest = await request.get(`${PUBLISHER.benefits}agent-manifest.json`);
  expect(manifest.headers()['access-control-allow-origin']).toBe('*');
  const home = await request.get(PUBLISHER.benefits);
  expect(home.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const bridge = await request.get(`${PUBLISHER.benefits}bridge/action-bridge.html`);
  expect(bridge.headers()['content-security-policy']).not.toContain('frame-ancestors');
  expect((await request.get(`${PUBLISHER.benefits}does-not-exist`)).status()).toBe(404);
});

test('the assistant panel does not overlap its settings', async ({ page }) => {
  for (const url of ['/', PUBLISHER.benefits]) {
    await page.goto(url);
    const input = page.locator('#ns-input');
    await expect(input).toBeVisible();
    const inputBox = await input.boundingBox();
    const settings = await page.locator('[data-ns-slot="settings"]').boundingBox();
    expect(settings?.y).toBeGreaterThanOrEqual((inputBox?.y ?? 0) + (inputBox?.height ?? 0));
  }
});
