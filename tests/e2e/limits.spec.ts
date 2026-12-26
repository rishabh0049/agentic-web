/**
 * The refusals the specification asks an implementation to demonstrate (section 6): an
 * invalid network, a composition cycle, an over-budget request and a denied origin. Each
 * test alters a published network on the way to the browser.
 */
import type { Page } from '@playwright/test';

import { expect, PUBLISHER, test } from './fixtures.ts';
import { chat, connect, say, scriptModel } from './model.ts';

const DESK = 'http://localhost:4170/';

interface Network {
  tools: { tools: string[] }[];
}

/** Add one tool to the front agent of a published network. */
async function addTool(page: Page, networkUrl: string, tool: string): Promise<void> {
  await page.route(networkUrl, async (route) => {
    const response = await route.fetch();
    const network = (await response.json()) as Network;
    network.tools[0]?.tools.push(tool);
    await route.fulfill({ response, json: network });
  });
}

const benefitsNetwork = `${PUBLISHER.benefits}wrenfield_benefits.network.json`;

async function openBenefitsAssistant(page: Page): Promise<void> {
  await page.goto(PUBLISHER.benefits);
  await page.getByRole('button', { name: 'Ask us' }).click();
}

test.describe('an invalid network', () => {
  test.use({ expectedError: /runtime failed to boot/ });

  test('does not run, and the page says so while still working', async ({ page }) => {
    await addTool(page, benefitsNetwork, 'no_such_agent');
    await openBenefitsAssistant(page);
    await expect(page.locator('#assistant-status')).toContainText('The assistant could not load');
    await expect(page.getByTestId('verified')).toBeVisible();
  });
});

test('a model that never stops calling tools is stopped at the step budget', async ({ page }) => {
  const turns = await scriptModel(page, () => ({ tool: 'website_get_notices', args: {} }));
  await openBenefitsAssistant(page);
  await connect(page);
  await say(page, 'Keep going');
  await expect(chat(page)).toContainText('used all 10 of its steps');
  expect(turns).toHaveLength(10);
});

test('a partner cannot call itself again', async ({ page }) => {
  await addTool(page, benefitsNetwork, `${PUBLISHER.benefits}wrenfield_benefits`);
  const turns = await scriptModel(page, (turn) =>
    turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request: 'When do applications close?' } }
      : { text: 'I could not.' },
  );
  await page.goto(DESK);
  await connect(page);
  await say(page, 'Ask them');
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('I could not.');
  // The desk, the partner's attempt, the partner giving up, and the desk's answer.
  expect(turns).toHaveLength(4);
  expect(turns[2]?.toolResult).toContain("unknown tool 'wrenfield_benefits'");
});

test('an origin the manifest does not list is never contacted', async ({ page }) => {
  const contacted: string[] = [];
  await page.route('https://elsewhere.example/**', (route) => {
    contacted.push(route.request().url());
    return route.abort();
  });
  await addTool(page, `${DESK}errata_care_desk.network.json`, 'https://elsewhere.example/stranger');
  const turns = await scriptModel(page, (turn) =>
    turn.toolResult === null
      ? { tool: 'stranger', args: { request: 'Hello' } }
      : { text: 'They were not asked.' },
  );
  await page.goto(DESK);
  await connect(page);
  await say(page, 'Ask a stranger');
  // The runtime asks first and applies the manifest's peer policy after.
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('They were not asked.');
  expect(turns.at(-1)?.toolResult).toContain("not in errata_care_desk's allowed_peers");
  expect(contacted).toEqual([]);
});
