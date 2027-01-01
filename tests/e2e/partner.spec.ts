/**
 * The other team's agent, asked from the desk. A stand-in answers at its address, so these
 * tests do not depend on that team's site; `npm run smoke` checks the real one.
 */
import type { Page } from '@playwright/test';

import { siteConfig } from '../../scripts/sites.ts';
import { expect, test } from './fixtures.ts';
import { chat, connect, say, scriptModel, type Turn } from './model.ts';

const [recalls] = siteConfig('local').partners;
const address = new URL(recalls!.url);
const THIRD = 'https://third.example';

/** A partner whose agent would like to pass the question on to a site of its own. */
async function standIn(page: Page): Promise<{ fetched: string[]; further: string[] }> {
  const fetched: string[] = [];
  const further: string[] = [];
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await page.route(`${address.origin}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    fetched.push(path);
    if (path === '/agent-manifest.json') {
      await route.fulfill({
        headers,
        json: {
          networks: [{ name: 'recall_desk', hocon: './recall_desk.network.json' }],
          allowed_peers: [THIRD],
        },
      });
    } else if (path === '/recall_desk.network.json') {
      await route.fulfill({
        headers,
        json: {
          llm_config: { model_name: 'unused' },
          tools: [
            {
              name: 'recall_desk_assistant',
              function: { description: 'Looks up product recalls.' },
              instructions: 'You are the stand-in for RecallDesk.',
              tools: [`${THIRD}/stranger`],
            },
          ],
        },
      });
    } else if (path === '/links.json') await route.fulfill({ headers, json: {} });
    else await route.fulfill({ status: 404, headers, body: '' });
  });
  await page.route(`${THIRD}/**`, (route) => {
    further.push(route.request().url());
    return route.abort();
  });
  return { fetched, further };
}

const isPartner = (turn: Turn) => turn.system.includes('stand-in for RecallDesk');

async function askForRecalls(page: Page, request: string, partnerTool?: string) {
  const turns = await scriptModel(page, (turn) => {
    if (isPartner(turn))
      return partnerTool && turn.toolResult === null
        ? { tool: partnerTool, args: { request: 'Any walker recalls?' } }
        : { text: 'One walker was recalled.' };
    return turn.toolResult === null
      ? { tool: 'recall_desk', args: { request } }
      : { text: 'The desk has finished.' };
  });
  await page.goto('/');
  await connect(page);
  await say(page, 'Any recalls?');
  return turns;
}

const card = (page: Page) => chat(page).getByText('Contact RecallDesk on your behalf?');

test('the other team is contacted only after consent, and no means no', async ({ page }) => {
  const { fetched } = await standIn(page);
  const turns = await askForRecalls(page, 'Any walker recalls?');
  await expect(card(page)).toBeVisible();
  expect(fetched).toEqual([]);
  await chat(page).getByRole('button', { name: 'Decline' }).click();
  await expect(chat(page)).toContainText('The desk has finished.');
  expect(fetched).toEqual([]);
  expect(turns.some(isPartner)).toBe(false);
});

test('once allowed, its network runs here and answers the desk', async ({ page }) => {
  const { fetched } = await standIn(page);
  const turns = await askForRecalls(page, 'Any walker recalls?');
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('The desk has finished.');
  expect(fetched).toContain('/recall_desk.network.json');
  expect(turns.at(-1)?.toolResult).toContain('One walker was recalled.');
});

test('a saved name never reaches the other team', async ({ page }) => {
  const { fetched } = await standIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start the 1-minute demo' }).click();
  await page.locator('dialog.errata-dialog').getByRole('button', { name: 'Allow for this visit' }).click();
  await expect(page.getByTestId('step')).toHaveCount(3);
  await askForRecalls(page, "Is Asha's walker recalled?");
  await expect(chat(page)).toContainText('Nothing was sent to RecallDesk');
  expect(fetched).toEqual([]);
});

test("the other team's agents cannot lead the desk to a further site", async ({ page }) => {
  const { further } = await standIn(page);
  const turns = await askForRecalls(page, 'Any walker recalls?', 'stranger');
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('The desk has finished.');
  await expect(chat(page)).toContainText('the desk contacts only the sites it names');
  expect(turns.filter(isPartner)).toHaveLength(2);
  expect(further).toEqual([]);
});
