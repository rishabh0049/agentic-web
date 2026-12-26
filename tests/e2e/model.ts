/** A scripted stand-in for the model, shared by the agent tests and the screenshots. */
import type { Page } from '@playwright/test';

import { readSitesFile } from '../../scripts/sites.ts';

const { router, model } = readSitesFile();

export interface Turn {
  system: string;
  /** The visitor's latest message, as the model receives it. */
  message: string;
  /** Content of the latest tool result, or null when the model is asked for the first time. */
  toolResult: string | null;
}

export type Reply = { text: string } | { tool: string; args: object };

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };

function stream(reply: Reply): string {
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ model: 'scripted', choices: [{ delta, finish_reason: finish }] })}\n\n`;
  const body =
    'text' in reply
      ? chunk({ content: reply.text }, null) + chunk({}, 'stop')
      : chunk(
          {
            tool_calls: [
              {
                index: 0,
                id: `call_${Math.random().toString(36).slice(2)}`,
                type: 'function',
                function: { name: reply.tool, arguments: JSON.stringify(reply.args) },
              },
            ],
          },
          null,
        ) + chunk({}, 'tool_calls');
  return `${body}data: [DONE]\n\n`;
}

export async function scriptModel(page: Page, script: (turn: Turn) => Reply): Promise<Turn[]> {
  const turns: Turn[] = [];
  await page.route(`${router}/**`, async (route) => {
    if (route.request().url().endsWith('/models')) {
      await route.fulfill({ headers: CORS, json: { data: [{ id: model }] } });
      return;
    }
    const body = route.request().postDataJSON() as { messages: { role: string; content: unknown }[] };
    const last = body.messages.at(-1);
    const turn: Turn = {
      system: String(body.messages[0]?.content),
      message: String(body.messages.findLast((m) => m.role === 'user')?.content),
      toolResult: last?.role === 'tool' ? String(last.content) : null,
    };
    turns.push(turn);
    await route.fulfill({ headers: CORS, contentType: 'text/event-stream', body: stream(script(turn)) });
  });
  return turns;
}

/** One tool call, then a closing sentence. */
export const once = (tool: string, args: object, closing: string) => (turn: Turn) =>
  turn.toolResult === null ? { tool, args } : { text: closing };

export async function connect(page: Page) {
  await page.getByRole('button', { name: 'AI settings' }).click();
  await page.locator('#ns-key').fill('test-key-not-real');
  await page.locator('#ns-apply').click();
}

export async function say(page: Page, message: string) {
  await page.locator('#ns-input').fill(message);
  await page.locator('#ns-send').click();
}

export const chat = (page: Page) => page.locator('#ns-msgs');
