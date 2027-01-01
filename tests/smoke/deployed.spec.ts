/**
 * Checks the deployed sites, at the addresses in sites.config.json: `npm run smoke`.
 * A script stands in for the model, so it needs no key.
 */
import { PUBLISHER_INFO, siteConfig } from '../../scripts/sites.ts';
import { dialog, expect, PUBLISHER, startDemo, statuses, steps, test, weekLater } from '../e2e/fixtures.ts';
import { chat, connect, say, scriptModel } from '../e2e/model.ts';

test('other sites may read each organisation, and only the bridge may be framed', async ({ request }) => {
  for (const { key, network } of PUBLISHER_INFO) {
    for (const file of ['agent-manifest.json', `${network}.network.json`, 'errata.json']) {
      const response = await request.get(`${PUBLISHER[key]}${file}`);
      expect(response.status(), `${key} ${file}`).toBe(200);
      expect(response.headers()['access-control-allow-origin']).toBe('*');
    }
    const page = await request.get(PUBLISHER[key]);
    expect(page.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    const bridge = await request.get(`${PUBLISHER[key]}bridge/action-bridge.html`);
    expect(bridge.status()).toBe(200);
    expect(bridge.headers()['content-security-policy']).not.toContain('frame-ancestors');
  }
});

// Another team runs this one, so it can change without anything here changing.
test("the other team's network can still be read from the desk", async ({ request }) => {
  for (const { name, url } of siteConfig('production').partners) {
    const site = new URL('./', url).href;
    for (const file of ['agent-manifest.json', `${url.slice(site.length)}.network.json`]) {
      const response = await request.get(`${site}${file}`);
      expect(response.status(), `${name} ${file}`).toBe(200);
      expect(response.headers()['access-control-allow-origin']).toBe('*');
    }
  }
});

test('the demo finds the step that a correction broke', async ({ page }) => {
  await startDemo(page);
  await weekLater(page);
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(steps(page).first()).toHaveAttribute('data-status', 'action-needed');
  expect(await statuses(page)).toEqual(['action-needed', 'still-ok', 'unchanged']);
});

test("the desk asks an organisation's own agent, after consent", async ({ page }) => {
  let partnerRead = '';
  await scriptModel(page, (turn) => {
    if (turn.system.includes('You are the assistant for Wrenfield Aging Services')) {
      if (turn.toolResult === null) return { tool: 'website_get_notices', args: {} };
      partnerRead = turn.toolResult;
      return { text: 'Applications close on 26 March 2027.' };
    }
    return turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request: 'When do home support applications close?' } }
      : { text: 'They close on 26 March 2027.' };
  });
  await startDemo(page);
  await connect(page);
  await say(page, 'Ask Wrenfield when applications close');
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('They close on 26 March 2027.');
  // The answer came from the publisher's signed notices, read through its own page.
  expect(partnerRead).toContain('application-deadline');
});

test('an organisation marks what was sent, and passes the date to the desk', async ({ page }) => {
  await page.goto(PUBLISHER.benefits);
  await expect(page.getByTestId('verified')).toBeVisible();
  await page.getByLabel('Your first name').fill('Sam');
  await page.getByLabel('What would help most').selectOption('Meals delivered');
  await page.getByLabel('Day you will bring your documents').fill('2027-03-19');
  await page.getByRole('button', { name: 'Send application' }).click();
  await page.getByLabel('Demo: show this page one week later').check();
  await expect(page.getByTestId('sent')).toContainText('Needs a new day');
  const opened = page.context().waitForEvent('page');
  await page.getByRole('link', { name: 'Watch this date in Errata' }).click();
  const desk = await opened;
  await expect(dialog(desk)).toContainText('Add this to your plan?');
});
