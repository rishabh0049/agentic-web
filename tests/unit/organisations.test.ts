import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addWatched, watchQuestion } from '../../sites/desk/src/watched.ts';
import {
  makeReview,
  pageActions,
  requestStatus,
  reviewFill,
  reviewSend,
  shown,
} from '../../sites/publisher/src/page-actions.ts';
import { PageStore } from '../../sites/publisher/src/page-store.ts';
import { readOwnFeed } from '../../sites/publisher/src/publisher-data.ts';
import { checkOptions, problemsOf, SERVICES, type Values } from '../../sites/publisher/src/services.ts';
import type { ActionDefinition, ReviewItem } from '../../src/shared/runtime-types.ts';
import type { PublisherKey } from '../../src/shared/site-config.ts';
import { parseWatchLink, watchLink, type Watched } from '../../src/shared/watch-link.ts';
import { BASE, CONFIG, demoWorld, makeDesk, type World } from './desk-fixture.ts';
import { extend } from './helpers.ts';
import type { Feed } from '../../src/kit/types.ts';

/** The official runtime's own registry, so that definitions are judged by the real rules. */
const runtime = (await import(
  /* @vite-ignore */ path.resolve('vendor/agentify-website/runtime/actions.js')
)) as {
  ActionRegistry: new () => { register: (scope: object, definition: ActionDefinition) => string };
  validateData: (schema: object, value: unknown) => void;
};

/** The demo organisations' feeds are dated around the desk fixture's clock. */
const DEMO_DATE = '2027-01-01';

let world: World;
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = await demoWorld();
});

async function page(key: PublisherKey): Promise<PageStore> {
  const store = new PageStore(
    SERVICES[key],
    (phase) => readOwnFeed(BASE[key], phase, world.web.fetcher, DEMO_DATE),
    DEMO_DATE,
  );
  await store.load();
  return store;
}

const call = async (actions: ActionDefinition[], name: string, args: Record<string, unknown> = {}) => {
  const action = actions.find((a) => a.name === name);
  if (!action) throw new Error(`no action ${name}`);
  runtime.validateData(action.inputSchema, args);
  return (await action.execute(args)) as Record<string, any>;
};

const application = { firstName: 'Sam', help: 'Meals delivered', handInDate: '2027-03-19' };
const appointment = { firstName: 'Sam', reason: 'Check-up', date: '2027-02-15', time: 'Morning' };
const ride = {
  firstName: 'Sam',
  pickup: '12 Mill Lane',
  destination: 'Wrenfield Market',
  time: '09:00',
  date: '2027-01-04',
};

describe('page actions', () => {
  it('are accepted by the official runtime, and everything but reading asks first', async () => {
    for (const key of ['benefits', 'clinic', 'transit'] as const) {
      const store = await page(key);
      const actions = pageActions(store, 'Name');
      const registry = new runtime.ActionRegistry();
      for (const action of actions) registry.register({ base: BASE[key], network: 'n' }, action);
      expect(actions.map((a) => [a.name, a.effect, a.availability])).toEqual([
        ['get_page', 'read', undefined],
        [store.service.fill, 'irreversible', undefined],
        [store.service.send, 'irreversible', undefined],
      ]);
    }
  });

  it('fill the form, say what is still needed, and send nothing', async () => {
    const store = await page('benefits');
    const actions = pageActions(store, 'Wrenfield');
    const filled = await call(actions, 'fill_application', { firstName: ' Sam ' });
    expect(filled.form).toEqual({ firstName: 'Sam' });
    expect(filled.stillNeeded).toHaveLength(2);
    expect(filled.problems).toEqual([]);
    expect(store.getState().problems).toEqual([]);

    const late = await call(actions, 'fill_application', { handInDate: '2027-04-02' });
    expect(late.problems).toEqual(['Applications close on 26 Mar 2027. Choose that day or earlier.']);
    expect(store.getState().requests).toEqual([]);
    expect(store.getState().touched).toMatchObject({ part: 'form', fields: ['handInDate'] });
  });

  it('send, report what was sent, and replace it when asked', async () => {
    const store = await page('benefits');
    const actions = pageActions(store, 'Wrenfield');
    expect(await call(actions, 'submit_application', application)).toMatchObject({
      ok: true,
      reference: 'HS-1',
    });
    const read = await call(actions, 'get_page');
    expect(read).toMatchObject({ today: DEMO_DATE, form: {}, organisation: 'Wrenfield' });
    expect(read.sent).toEqual([expect.objectContaining({ reference: 'HS-1', status: 'Received' })]);
    expect(read.offers).toHaveLength(3);

    expect(await call(actions, 'submit_application', { ...application, replaces: 'hs-9' })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('HS-9') as string,
    });
    await call(actions, 'submit_application', { ...application, replaces: 'hs-1' });
    expect(store.getState().requests.map((r) => r.reference)).toEqual(['HS-2']);
  });

  it('refuse a request that breaks a rule, without asking the visitor', async () => {
    const store = await page('transit');
    const tooSoon = { ...ride, date: '2027-01-02' };
    await expect(reviewSend(store, 'Dial-a-Ride', 'https://transit.example', tooSoon)).resolves.toEqual({
      refusal: 'Nothing was sent. Rides need 2 days of notice. The earliest day is 3 Jan 2027.',
    });
    const outcome = await reviewSend(store, 'Dial-a-Ride', 'https://transit.example', ride);
    expect(outcome).toMatchObject({
      review: { title: 'Book this ride?', confirm: 'Book this ride', decline: "Don't book it" },
    });
    const review = 'review' in outcome ? outcome.review : null;
    expect(review?.details).toContainEqual(['Day of the ride', '4 Jan 2027']);
    expect(review?.details).toContainEqual([
      'Current rule',
      'Book a door-to-door ride at least 2 days ahead.',
    ]);
    expect(review?.technical).toContain('"book_ride"');
    expect(review?.technical).toContain('"https://transit.example"');
  });
});

describe('the confirmation before sending', () => {
  const item = (action: string, args: object = ride, origin = 'https://transit.example'): ReviewItem => ({
    action,
    origin,
    effect: 'irreversible',
    arguments: args as Record<string, unknown>,
  });

  async function hooks(answer: boolean) {
    const store = await page('transit');
    const confirm = vi.fn(() => Promise.resolve(answer));
    const runtimeReview = vi.fn(() => Promise.resolve(false));
    const review = makeReview({
      store,
      organisation: 'Dial-a-Ride',
      ownOrigin: 'https://transit.example',
      confirm,
      runtimeReview,
    });
    return { review, confirm, runtimeReview };
  }

  it('asks in the page’s words and returns the answer', async () => {
    const { review, confirm } = await hooks(true);
    await expect(review([item('book_ride')])).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('leaves anything that is not this page’s send to the runtime', async () => {
    const { review, confirm, runtimeReview } = await hooks(true);
    await review([item('book_ride', ride, 'https://elsewhere.example')]);
    await review([item('other_action')]);
    expect(runtimeReview).toHaveBeenCalledTimes(2);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('refuses two at once, and a request that breaks a rule', async () => {
    const { review, confirm } = await hooks(true);
    await expect(review([item('fill_ride'), item('book_ride')])).rejects.toThrow('one thing at a time');
    await expect(review([item('book_ride', { ...ride, date: '2027-01-01' })])).rejects.toThrow('notice');
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('the confirmation before filling in', () => {
  const fill = async (args: Record<string, unknown>) =>
    reviewFill(await page('clinic'), 'https://clinic.example', args);

  it('shows where each value goes, and only the values given', async () => {
    const outcome = await fill({ firstName: 'Sam', date: '', bring: [], replaces: 'cg-1' });
    expect(outcome).toMatchObject({
      review: {
        title: 'Fill in this form?',
        details: [
          ['Into', 'The appointment form on this page'],
          ["Patient's first name", 'Sam'],
          ['Preferred day', 'Left empty'],
          ['What you have ready', 'Nothing ticked'],
          ['Replaces', 'CG-1'],
        ],
        decline: "Don't fill it",
      },
    });
  });

  it('refuses when there is nothing to fill in, without asking', async () => {
    for (const args of [{}, { firstName: '  ' }, { replaces: 'CG-1' }])
      await expect(fill(args)).resolves.toMatchObject({ refusal: expect.any(String) as string });
  });

  it('is what the runtime asks for the fill action', async () => {
    const store = await page('transit');
    const confirm = vi.fn(() => Promise.resolve(false));
    const review = makeReview({
      store,
      organisation: 'Dial-a-Ride',
      ownOrigin: 'https://transit.example',
      confirm,
      runtimeReview: () => Promise.resolve(false),
    });
    const item = {
      action: 'fill_ride',
      origin: 'https://transit.example',
      effect: 'irreversible',
      arguments: { firstName: 'Sam' },
    } as const;
    await expect(review([item])).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirm: 'Fill it in' }));
    expect(store.getState().draft).toEqual({});
  });
});

describe('page state', () => {
  it('flags what was sent when the rule is corrected', async () => {
    const store = await page('transit');
    store.send({ ...ride, date: '2027-01-10' });
    store.send({ ...ride, date: '2027-01-03' });
    const statuses = () => store.getState().requests.map((r) => requestStatus(store, r).label);
    expect(statuses()).toEqual(['Received', 'Received']);
    await store.load('week-later');
    expect(store.today()).toBe('2027-01-08');
    // Both were booked on 1 January: two days' notice was enough then, not now.
    expect(statuses()).toEqual(['Needs a new day', 'Rule changed, still fine']);
  });

  it('reminds about items still to bring without blocking the request', async () => {
    const store = await page('clinic');
    const result = store.send({ ...appointment, bring: ['photo id', 'Photo ID'] });
    expect(result.success).toBe(true);
    const [request] = store.getState().requests;
    expect(request?.values.bring).toEqual(['Photo ID']);
    expect(requestStatus(store, request!)).toMatchObject({ label: 'Still to bring', needsChange: false });
    expect(store.send({ ...appointment, bring: ['A goat'] }).success).toBe(false);
  });

  it('keeps the form, the problems and the list in step', async () => {
    const store = await page('benefits');
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    expect(store.send({}).success).toBe(false);
    expect(store.getState().problems.map((p) => p.field)).toEqual(['firstName', 'help', 'handInDate']);
    store.setValue('firstName', 'Sam');
    expect(store.getState().problems.map((p) => p.field)).toEqual(['help', 'handInDate']);
    store.send(application);
    store.change('HS-1');
    expect(store.getState().draft).toMatchObject({ ...application, replaces: 'HS-1' });
    store.change('HS-404');
    store.keepAsSent();
    expect(store.getState().draft).toEqual({});
    store.change('HS-1');
    store.cancel('HS-1');
    expect(store.getState()).toMatchObject({ requests: [], draft: application });
    stop();
    const calls = listener.mock.calls.length;
    store.setValue('firstName', 'Lee');
    expect(listener).toHaveBeenCalledTimes(calls);
  });

  it('takes the newest read, whatever order they finish in', async () => {
    const answers: (() => void)[] = [];
    const store = new PageStore(
      SERVICES.transit,
      (phase) =>
        new Promise((resolve) => {
          answers.push(
            () => void readOwnFeed(BASE.transit, phase, world.web.fetcher, DEMO_DATE).then(resolve),
          );
        }),
      DEMO_DATE,
    );
    void store.load('week-later');
    const waiting = store.ready();
    void store.load('now');
    answers[1]?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    answers[0]?.();
    await waiting;
    expect(store.getState()).toMatchObject({ phase: 'now', wanted: 'now' });
    expect(store.notice()?.version).toBe(1);
  });

  it('sends nothing while the rules cannot be checked', async () => {
    const store = new PageStore(
      SERVICES.clinic,
      () => Promise.resolve({ success: false, code: 'unavailable', error: 'Not reachable.' }),
      DEMO_DATE,
    );
    await store.load();
    expect(store.getState().feed).toEqual({ status: 'error', message: 'Not reachable.' });
    expect(store.send(appointment).success).toBe(false);
    expect(store.fill(appointment).wrong.map((p) => p.field)).toContain('form');
    expect(store.notice()).toBeUndefined();
  });

  it('cannot check a date once its rule is withdrawn', async () => {
    const key = world.keys.benefits!;
    const url = `${BASE.benefits}errata.week-later.json`;
    const later = world.web.files[url] as Feed;
    world.web.files[url] = await extend(later, key, {
      type: 'retract',
      noticeId: 'application-deadline',
      reason: 'Under review.',
      severity: 'urgent',
    });
    const store = await page('benefits');
    store.send(application);
    await store.load('week-later');
    expect(requestStatus(store, store.getState().requests[0]!).label).toBe('Rule withdrawn');
    expect(store.send(application).success).toBe(false);
  });
});

describe('form rules', () => {
  const today = DEMO_DATE;
  const wrong = (key: PublisherKey, values: Values) =>
    problemsOf(SERVICES[key], values, undefined, today).map((p) => p.message);

  it('cover each kind of field', () => {
    expect(wrong('clinic', { ...appointment, date: '2027-02-13' })).toEqual([
      'The clinic sees patients Monday to Friday.',
    ]);
    expect(wrong('clinic', { ...appointment, date: today })).toEqual(['Choose a day after today.']);
    expect(wrong('clinic', { ...appointment, date: 'soon' })).toEqual(['Enter a real date.']);
    expect(wrong('clinic', { ...appointment, time: 'Noon' })).toEqual(['Choose one of: Morning, Afternoon.']);
    expect(wrong('clinic', { ...appointment, firstName: 'x'.repeat(41) })).toEqual([
      'Use up to 40 ordinary characters.',
    ]);
    expect(wrong('clinic', { ...appointment, firstName: ['Sam'] })).toEqual([
      "Enter the patient's first name.",
    ]);
    expect(wrong('benefits', application)).toEqual([
      'We cannot check the current rule, so this cannot be done online. Please call us.',
    ]);
    expect(checkOptions(undefined)).toEqual([]);
  });

  it('show values as a person would read them', () => {
    const bring = SERVICES.clinic.fields.find((f) => f.name === 'bring')!;
    expect(shown(bring, {})).toBe('Nothing ticked');
    expect(SERVICES.transit.stepTitle(ride)).toBe('Ride to Wrenfield Market');
    expect(SERVICES.transit.summary(ride)).toBe('Wrenfield Market at 09:00');
  });
});

describe('watching a date on the desk', () => {
  const watched: Watched = {
    publisher: 'benefits',
    noticeId: 'application-deadline',
    title: 'Bring my documents',
    actOn: '2027-03-19',
    eventOn: '',
    have: [],
  };
  const hash = (value: unknown) => `#watch=${encodeURIComponent(JSON.stringify(value))}`;
  const parse = (value: unknown) => parseWatchLink(hash(value), CONFIG.publishers);

  it('round-trips through the link', () => {
    const link = new URL(watchLink(CONFIG.deskUrl, watched));
    expect(parseWatchLink(link.hash, CONFIG.publishers)).toEqual(watched);
  });

  it('refuses anything not well formed or not known', () => {
    for (const bad of [
      null,
      'text',
      { ...watched, publisher: 'elsewhere' },
      { ...watched, noticeId: 'ride-booking-notice' },
      { ...watched, title: '' },
      { ...watched, title: 'hidden\u202Etext' },
      { ...watched, actOn: 'tomorrow' },
      { ...watched, eventOn: 3 },
      { ...watched, have: 'Photo ID' },
      { ...watched, have: [''] },
    ])
      expect(parse(bad)).toBeNull();
    expect(parseWatchLink('#follow=x', CONFIG.publishers)).toBeNull();
    expect(parseWatchLink('#watch=%E0%A4%A', CONFIG.publishers)).toBeNull();
    expect(parseWatchLink(`#watch=${'a'.repeat(5000)}`, CONFIG.publishers)).toBeNull();
  });

  it('asks in plain words, naming the site it will contact', () => {
    const { desk } = makeDesk(world);
    const publisher = desk.publishers()[0]!;
    const question = watchQuestion({ ...watched, have: ['Photo ID'] }, publisher);
    expect(question.details).toContainEqual(['Address', 'https://benefits.example']);
    expect(question.details).toContainEqual(['Date', '19 Mar 2027']);
    expect(question.details).toContainEqual(['Your list', 'Photo ID']);
    expect(watchQuestion({ ...watched, actOn: '' }, publisher).details).toHaveLength(3);
  });

  it('adds the step once, without a second question', async () => {
    const { desk, consent, asked } = makeDesk(world);
    await expect(addWatched(desk, consent, watched)).resolves.toMatchObject({ success: true });
    expect(asked).toEqual([]);
    expect(desk.getState().steps.map((s) => s.title)).toEqual(['Bring my documents']);
    await expect(addWatched(desk, consent, watched)).resolves.toMatchObject({
      success: false,
      error: 'That is already in your plan.',
    });
  });

  it('watches a booking already made from today, and reports a date that cannot be met', async () => {
    const { desk, consent } = makeDesk(world);
    const booked: Watched = {
      publisher: 'transit',
      noticeId: 'ride-booking-notice',
      title: 'Ride',
      actOn: '2026-12-01',
      eventOn: '2027-02-01',
      have: [],
    };
    await expect(addWatched(desk, consent, booked)).resolves.toMatchObject({ success: true });
    await expect(addWatched(desk, consent, { ...watched, actOn: '2027-04-09' })).resolves.toMatchObject({
      success: false,
    });
    await expect(
      addWatched(desk, consent, { ...watched, noticeId: 'no-such-notice' }),
    ).resolves.toMatchObject({ success: false });
  });
});
