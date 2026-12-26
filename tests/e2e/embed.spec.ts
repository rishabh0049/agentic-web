/** The one-line element an organisation puts on its own website. */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, PUBLISHER, test } from './fixtures.ts';

/** A stranger's site with a strict policy, serving the script itself and one demo feed. */
async function countySite(page: Page, feed: string, scheme = 'https'): Promise<void> {
  await page.route(`${scheme}://county.example/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/errata-notices.js') {
      await route.fulfill({
        response: await route.fetch({ url: 'http://localhost:4170/errata-notices.js' }),
      });
    } else if (pathname === '/errata.json') {
      await route.fulfill({ response: await route.fetch({ url: `${PUBLISHER.benefits}${feed}` }) });
    } else if (pathname === '/') {
      await route.fulfill({
        contentType: 'text/html',
        headers: {
          'content-security-policy': "default-src 'self'; require-trusted-types-for 'script'",
        },
        body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>County</title>
          <script type="module" src="/errata-notices.js"></script></head>
          <body><main><h1>County office</h1><errata-notices src="/errata.json"></errata-notices></main></body></html>`,
      });
    } else await route.fulfill({ status: 204 });
  });
  await page.goto(`${scheme}://county.example/`);
}

test('another website shows verified notices and what changed', async ({ page }) => {
  await countySite(page, 'errata.week-later.json');
  const notices = page.locator('errata-notices');
  await expect(notices.getByRole('heading', { name: /Notices from/ })).toBeVisible();
  await expect(notices).toContainText('What has changed');
  await expect(notices).toContainText('5 March 2027');
  await expect(notices).toContainText('Signature checked in your browser.');
  await expect(notices.getByRole('link', { name: 'Get changes in your calendar' })).toHaveAttribute(
    'href',
    'webcal://county.example/errata.ics',
  );
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

test('an edited file shows no notices at all', async ({ page }) => {
  await countySite(page, 'errata.forged.json');
  const notices = page.locator('errata-notices');
  await expect(notices).toContainText('could not be verified, so none are shown');
  await expect(notices.getByRole('listitem')).toHaveCount(0);
});

test('a page without https says why it shows nothing', async ({ page }) => {
  await countySite(page, 'errata.json', 'http');
  await expect(page.locator('errata-notices')).toContainText('must be served over https');
});

test('the script is readable by other sites', async ({ request }) => {
  const response = await request.get('/errata-notices.js');
  expect(response.headers()['access-control-allow-origin']).toBe('*');
});
