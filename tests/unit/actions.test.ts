import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { describeWrite, deskActions, registerDeskActions } from '../../sites/desk/src/actions.ts';
import { makeHooks } from '../../sites/desk/src/assistant-hooks.ts';
import type { ActionDefinition, ReviewItem } from '../../src/shared/runtime-types.ts';
import { publisherActions, correctionsOf, readOwnFeed } from '../../sites/publisher/src/publisher-data.ts';
import { verifyFeed } from '../../src/kit/feed.ts';
import { BASE, CONFIG, demoWorld, makeDesk, type World } from './desk-fixture.ts';
import { extend, NOW } from './helpers.ts';
import type { Feed } from '../../src/kit/types.ts';

/** The official runtime's own registry, so that definitions are judged by the real rules. */
const runtime = (await import(
  /* @vite-ignore */ path.resolve('vendor/agentify-website/runtime/actions.js')
)) as {
  ActionRegistry: new () => {
    register: (scope: object, definition: ActionDefinition) => string;
  };
  validateData: (schema: object, value: unknown) => void;
};

let world: World;
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = await demoWorld();
});

const call = async (actions: ActionDefinition[], name: string, args: Record<string, unknown> = {}) => {
  const action = actions.find((a) => a.name === name);
  if (!action) throw new Error(`no action ${name}`);
  runtime.validateData(action.inputSchema, args);
  return (await action.execute(args)) as Record<string, any>;
};

describe('desk actions', () => {
  it('are accepted by the official runtime, and every change asks first', () => {
    const { desk } = makeDesk(world);
    const registry = new runtime.ActionRegistry();
    registerDeskActions(
      { register: (d) => registry.register({ base: CONFIG.deskUrl, network: 'n' }, d) },
      desk,
      CONFIG,
    );
    const effects = Object.fromEntries(deskActions(desk, CONFIG).map((a) => [a.name, a.effect]));
    expect(effects).toEqual({
      get_care_record: 'read',
      read_publisher_notices: 'read',
      check_for_corrections: 'read',
      save_notice: 'irreversible',
      add_plan_step: 'irreversible',
      update_plan_step: 'irreversible',
      add_calendar_reminders: 'irreversible',
      forget_everything: 'irreversible',
    });
  });

  it('are never shared with other sites', () => {
    const { desk } = makeDesk(world);
    for (const action of deskActions(desk, CONFIG)) expect(action.availability).toBeUndefined();
  });

  it('run the whole story for an agent', async () => {
    const { desk } = makeDesk(world);
    const actions = deskActions(desk, CONFIG);
    expect(await call(actions, 'read_publisher_notices', { publisher: 'benefits' })).toMatchObject({
      ok: true,
    });
    expect(
      await call(actions, 'save_notice', { publisher: 'benefits', noticeId: 'application-deadline' }),
    ).toMatchObject({ ok: true, saved: { version: 1 } });
    const step = {
      title: 'Apply',
      publisher: 'benefits',
      noticeId: 'application-deadline',
      actOn: '2027-03-19',
    };
    expect(await call(actions, 'add_plan_step', step)).toEqual({ ok: true, added: true });
    desk.advanceWeek();
    const checked = await call(actions, 'check_for_corrections');
    expect(checked.steps[0]).toMatchObject({ title: 'Apply', status: 'action-needed' });
    const record = await call(actions, 'get_care_record');
    expect(record.plan[0].lastResult.status).toBe('action-needed');
    expect(record.publisherPages).toHaveLength(3);
    expect(await call(actions, 'forget_everything')).toEqual({ ok: true });
    expect(desk.getState().steps).toEqual([]);
  });

  it('let an agent fix the step a correction broke', async () => {
    const { desk } = makeDesk(world);
    const actions = deskActions(desk, CONFIG);
    await desk.startDemo();
    desk.advanceWeek();
    const checked = await call(actions, 'check_for_corrections');
    const stepId = checked.steps[0].stepId as string;
    expect((await call(actions, 'get_care_record')).plan[0].stepId).toBe(stepId);

    const late = await call(actions, 'update_plan_step', { stepId, actOn: '2027-03-19' });
    expect(late).toMatchObject({ ok: false, reason: expect.stringContaining('5 Mar 2027') as string });
    expect(await call(actions, 'update_plan_step', { stepId, actOn: '2027-03-05' })).toEqual({
      ok: true,
      updated: true,
    });
    expect((await call(actions, 'get_care_record')).plan[0].lastResult.status).toBe('unchanged');
  });

  it('save calendar reminders, or say there is nothing to remind about', async () => {
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link });
    const { desk } = makeDesk(world);
    const actions = deskActions(desk, CONFIG);
    expect(await call(actions, 'add_calendar_reminders')).toMatchObject({ ok: false });
    expect(link.click).not.toHaveBeenCalled();
    await desk.startDemo();
    expect(await call(actions, 'add_calendar_reminders')).toMatchObject({ ok: true });
    expect(link.download).toBe('errata-reminders.ics');
    vi.unstubAllGlobals();
  });

  it('answer with a reason instead of throwing', async () => {
    const { desk } = makeDesk(world, { answers: ['deny'] });
    const actions = deskActions(desk, CONFIG);
    expect(await call(actions, 'read_publisher_notices', { publisher: 'clinic' })).toMatchObject({
      ok: false,
    });
    expect(await call(actions, 'check_for_corrections')).toMatchObject({ ok: false });
    expect(
      await call(actions, 'add_plan_step', {
        title: 't',
        publisher: 'clinic',
        noticeId: 'visit-documents',
        have: ['Photo ID'],
      }),
    ).toMatchObject({ ok: false });
  });
});

const item = (
  action: string,
  args: Record<string, unknown>,
  origin = 'https://desk.example',
): ReviewItem => ({
  action,
  origin,
  effect: 'irreversible',
  arguments: args,
});

describe('confirmation dialogs', () => {
  it('show the destination and every argument', async () => {
    const { desk } = makeDesk(world);
    await desk.readNotices('benefits');
    const save = describeWrite(
      item('save_notice', { publisher: 'benefits', noticeId: 'application-deadline' }),
      desk,
    );
    expect(save?.contacts).toBe('https://benefits.example');
    expect(JSON.stringify(save?.details)).toContain('26 March 2027');
    const add = describeWrite(
      item('add_plan_step', {
        title: 'Apply',
        publisher: 'clinic',
        noticeId: 'visit-documents',
        actOn: '2027-02-15',
        eventOn: '2027-02-20',
        have: ['ID'],
      }),
      desk,
    );
    for (const value of ['Apply', 'visit-documents', '2027-02-15', '2027-02-20', 'ID']) {
      expect(JSON.stringify(add?.details)).toContain(value);
    }
    expect(describeWrite(item('forget_everything', {}), desk)?.title).toContain('Delete');
    expect(describeWrite(item('something_else', {}), desk)).toBeNull();
    expect(
      describeWrite(item('save_notice', { publisher: 'ghost', noticeId: 'x' }), desk)?.contacts,
    ).toBeUndefined();
  });
});

describe('confirmation dialogs for fixing a step and saving reminders', () => {
  it('show the new notice, the new date and where it will go', async () => {
    const { desk } = makeDesk(world);
    await desk.startDemo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    const stepId = desk.getState().steps[0]!.id;
    const change = describeWrite(item('update_plan_step', { stepId, actOn: '2027-03-05' }), desk);
    expect(change?.contacts).toBe('https://benefits.example');
    for (const value of ['Send the home support application', '5 March 2027', '2027-03-05']) {
      expect(JSON.stringify(change?.details)).toContain(value);
    }
    expect(describeWrite(item('add_calendar_reminders', {}), desk)?.details).toEqual([['Plan steps', '3']]);
  });

  it('still show what was asked when the step does not exist, and contact nobody', () => {
    const { desk } = makeDesk(world);
    const change = describeWrite(item('update_plan_step', { stepId: 'nope', actOn: '2027-02-15' }), desk);
    expect(change?.contacts).toBeUndefined();
    expect(JSON.stringify(change?.details)).toContain('nope');
    expect(JSON.stringify(change?.details)).toContain('2027-02-15');
  });
});

describe('the hooks given to the runtime', () => {
  function hooks(overrides: { confirm?: boolean; decision?: string } = {}) {
    const made = makeDesk(world, { answers: [] });
    const notify = vi.fn();
    const runtimeReview = vi.fn(() => Promise.resolve(true));
    const runtimeConsent = vi.fn(() => Promise.resolve(overrides.decision ?? 'allow'));
    const built = makeHooks({
      desk: made.desk,
      consent: made.consent,
      config: CONFIG,
      ownOrigin: 'https://desk.example',
      confirm: () => Promise.resolve(overrides.confirm ?? true),
      notify,
      runtimeReview,
      runtimeConsent,
    });
    return { ...made, ...built, notify, runtimeReview, runtimeConsent };
  }

  const save = item('save_notice', { publisher: 'benefits', noticeId: 'application-deadline' });

  it('uses the desk dialog, and a confirmed contact is not asked twice', async () => {
    const h = hooks();
    await expect(h.review([save])).resolves.toBe(true);
    await expect(h.desk.saveNotice('benefits', 'application-deadline')).resolves.toMatchObject({
      success: true,
    });
    expect(h.asked).toHaveLength(0);
    expect(h.runtimeReview).not.toHaveBeenCalled();
  });

  it('grants nothing when the visitor says no', async () => {
    const h = hooks({ confirm: false });
    await expect(h.review([save])).resolves.toBe(false);
    await expect(h.desk.saveNotice('benefits', 'application-deadline')).resolves.toMatchObject({
      code: 'declined',
    });
  });

  it('leaves partner actions to the runtime dialog', async () => {
    const h = hooks();
    await h.review([item('save_notice', {}, 'https://benefits.example')]);
    expect(h.runtimeReview).toHaveBeenCalledOnce();
  });

  it('refuses several changes behind one confirmation', async () => {
    const h = hooks();
    await expect(h.review([save, save])).rejects.toThrow('one at a time');
  });

  it('stops a request that carries private details', () => {
    const h = hooks();
    h.desk.setPersonName('Asha Rao');
    const info = { kind: 'network', peerLabel: 'Ride', peerOrigin: 'transit.example' };
    expect(h.screen({ ...info, requestText: 'A ride for Asha on Monday' })).toBe(false);
    expect(h.notify).toHaveBeenCalledWith(expect.stringContaining('the name "Asha Rao"'));
    expect(h.screen({ ...info, requestText: 'A ride on Monday' })).toBe(true);
    expect(h.screen(info)).toBe(true);
  });

  it('remembers "always" for that publisher only', async () => {
    const h = hooks({ decision: 'always' });
    await expect(
      h.contact({ kind: 'network', peerLabel: 'B', peerOrigin: 'benefits.example', requestText: 'When?' }),
    ).resolves.toBe('always');
    await expect(h.desk.readNotices('benefits')).resolves.toMatchObject({ success: true });
    await expect(h.desk.readNotices('clinic')).resolves.toMatchObject({ code: 'declined' });
    await h.contact({ kind: 'network', peerLabel: 'x', peerOrigin: 'unknown.example' });
    expect(h.runtimeConsent).toHaveBeenCalledTimes(2);
  });
});

describe('publisher actions', () => {
  it('are accepted by the official runtime, shared only through the bridge', () => {
    for (const shared of [false, true]) {
      const registry = new runtime.ActionRegistry();
      for (const action of publisherActions(BASE.benefits, world.web.fetcher, shared, CONFIG.demoDate)) {
        registry.register({ base: BASE.benefits, network: 'n' }, action);
        expect(action.effect).toBe('read');
        expect(action.availability).toBe(shared ? 'bridge' : undefined);
      }
    }
  });

  it('give today by default and the demo week on request', async () => {
    const actions = publisherActions(BASE.benefits, world.web.fetcher, true, CONFIG.demoDate);
    const today = await call(actions, 'get_notices');
    expect(today.notices[0].version).toBe(1);
    expect((await call(actions, 'get_corrections')).corrections).toEqual([]);
    const later = await call(actions, 'get_corrections', { asOf: 'week-later' });
    expect(later.corrections[0]).toMatchObject({ noticeId: 'application-deadline', severity: 'urgent' });
  });

  it('report nothing rather than unverified text', async () => {
    delete world.web.files[`${BASE.benefits}errata.json`];
    const actions = publisherActions(BASE.benefits, world.web.fetcher, true, CONFIG.demoDate);
    expect(await call(actions, 'get_notices')).toMatchObject({ ok: false });
    world.web.files[`${BASE.benefits}errata.json`] = { nonsense: true };
    await expect(
      readOwnFeed(BASE.benefits, 'now', world.web.fetcher, CONFIG.demoDate),
    ).resolves.toMatchObject({
      success: false,
    });
  });

  it('list withdrawals and rotations correctly', async () => {
    const source = world.web.files[`${BASE.benefits}errata.json`] as Feed;
    const gone = await extend(source, world.keys.benefits!, {
      type: 'retract',
      noticeId: 'office-hours',
      reason: 'Office closed.',
      severity: 'info',
    });
    const verified = await verifyFeed(gone, { now: NOW });
    expect(verified.success && correctionsOf(verified.data)[0]).toMatchObject({
      after: null,
      reason: 'Office closed.',
    });
  });
});
