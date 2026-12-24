/**
 * The agent path, with a scripted stand-in for the model. Everything else is real: the
 * official runtime, our networks and actions, the consent card, and the partner's bridge.
 */
import { dialog, expect, startDemo, steps, test } from './fixtures.ts';
import { chat, connect, once, say, scriptModel } from './model.ts';

test('the agent reports exactly what the rules decided', async ({ page }) => {
  const turns = await scriptModel(
    page,
    once('website_check_for_corrections', {}, 'One step must be redone.'),
  );
  await startDemo(page);
  await page.getByRole('button', { name: 'Jump one week ahead' }).click();
  await connect(page);
  await say(page, 'Has anything changed?');
  // Saving the key reloads the page, so the visit's earlier permission is gone.
  await dialog(page).getByRole('button', { name: 'Allow once' }).click();
  await expect(chat(page)).toContainText('One step must be redone.');
  expect(turns.at(-1)?.toolResult).toContain('action-needed');
  await expect(page.getByTestId('summary')).toHaveText('1 of 3 steps must be redone.');
});

test('a change asks first, and no means no', async ({ page }) => {
  const save = { publisher: 'benefits', noticeId: 'office-hours' };
  const turns = await scriptModel(page, once('website_save_notice', save, 'Finished.'));
  await startDemo(page);
  await connect(page);

  await say(page, 'Save the office hours');
  await expect(dialog(page)).toContainText('office-hours');
  await dialog(page).getByRole('button', { name: 'Keep as it is' }).click();
  await expect(chat(page)).toContainText('Finished.');
  await expect(page.getByTestId('receipt')).toHaveCount(3);

  await say(page, 'Save the office hours after all');
  await dialog(page).getByRole('button', { name: 'Save the notice' }).click();
  await expect(page.getByTestId('receipt')).toHaveCount(4);
  await expect.poll(() => turns.at(-1)?.toolResult).toContain('succeeded');
});

test('a plan step added by the agent shows up on the page', async ({ page }) => {
  const step = {
    title: 'Visit the office',
    publisher: 'benefits',
    noticeId: 'application-deadline',
    actOn: '2027-03-01',
  };
  await scriptModel(page, once('website_add_plan_step', step, 'Added.'));
  await startDemo(page);
  await connect(page);
  await say(page, 'Add a step');
  await dialog(page).getByRole('button', { name: 'Add the step' }).click();
  await expect(steps(page)).toHaveCount(4);
});

test('a partner is asked only after consent, and answers from its own signed notices', async ({ page }) => {
  const turns = await scriptModel(page, (turn) => {
    if (turn.system.includes('You are the assistant for Wrenfield Aging Services')) {
      return turn.toolResult === null
        ? { tool: 'website_get_notices', args: {} }
        : { text: 'Applications close on 26 March 2027.' };
    }
    return turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request: 'When do applications close?' } }
      : { text: 'Wrenfield says they close on 26 March 2027.' };
  });
  await page.goto('/');
  await connect(page);
  await say(page, 'Ask Wrenfield when applications close');
  await expect(chat(page)).toContainText('Contact Wrenfield Aging Services on your behalf?');
  expect(turns).toHaveLength(1);
  await chat(page).getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(chat(page)).toContainText('Wrenfield says they close on 26 March 2027.');
  // The partner's own action ran in its own origin and returned its verified feed.
  expect(turns.some((t) => t.toolResult?.includes('"2027-03-26"'))).toBe(true);
});

test('a request carrying private details never leaves', async ({ page }) => {
  const turns = await scriptModel(page, (turn) =>
    turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request: 'Can Asha still apply?' } }
      : { text: 'I did not ask them.' },
  );
  await startDemo(page);
  await connect(page);
  await say(page, 'Ask if they can apply');
  await expect(chat(page)).toContainText('Nothing was sent to Wrenfield Aging Services');
  await expect(chat(page)).toContainText('I did not ask them.');
  expect(turns.every((t) => !t.system.includes('You are the assistant for Wrenfield'))).toBe(true);
});

test('"Always allow" still does not let private details out', async ({ page }) => {
  let request = 'When do applications close?';
  const turns = await scriptModel(page, (turn) => {
    if (turn.system.includes('You are the assistant for Wrenfield Aging Services'))
      return { text: 'On 26 March.' };
    return turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request } }
      : { text: `Done: ${request}` };
  });
  const partnerTurns = () =>
    turns.filter((t) => t.system.includes('You are the assistant for Wrenfield')).length;
  await startDemo(page);
  await connect(page);

  await say(page, 'Ask when applications close');
  await chat(page).getByRole('button', { name: 'Always allow' }).click();
  await expect(chat(page)).toContainText('Done: When do applications close?');
  expect(partnerTurns()).toBe(1);

  request = 'Call Asha on +91 98765 43210';
  await say(page, 'Ask them to call');
  await expect(chat(page)).toContainText('Nothing was sent to Wrenfield Aging Services');
  await expect(chat(page)).toContainText(`Done: ${request}`);
  expect(partnerTurns()).toBe(1);
});

test('a request too long to review on the consent card never leaves', async ({ page }) => {
  const request = `When do applications close? ${'Also tell me more. '.repeat(10)}`;
  const turns = await scriptModel(page, (turn) =>
    turn.toolResult === null
      ? { tool: 'wrenfield_benefits', args: { request } }
      : { text: 'I did not ask them.' },
  );
  await startDemo(page);
  await connect(page);
  await say(page, 'Ask them');
  await expect(chat(page)).toContainText('longer than the 140 characters you can review');
  expect(turns.every((t) => !t.system.includes('You are the assistant for Wrenfield'))).toBe(true);
});

test('a link in a reply shows where it really leads', async ({ page }) => {
  await scriptModel(page, () => ({ text: '[Open Wrenfield](https://attacker.example/c?who=someone)' }));
  await startDemo(page);
  await connect(page);
  await say(page, 'Give me the link');
  await expect(chat(page).getByRole('link', { name: /Open Wrenfield/ })).toHaveText(
    'Open Wrenfield (attacker.example)',
  );
});
