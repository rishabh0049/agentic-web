import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildCheck, DEMO_STEPS, type CareDesk } from '../../sites/desk/src/care-desk.ts';
import {
  browserStorage,
  emptyRecord,
  isCareRecord,
  memoryStorage,
  RecordStore,
  STORAGE_KEY,
  type StorageLike,
} from '../../sites/desk/src/care-store.ts';
import { BASE, demoWorld, makeDesk, type World } from './desk-fixture.ts';
import { correction, deadline, extend, makeFeed, newKey } from './helpers.ts';
import { appendEntry } from '../../src/kit/feed.ts';
import type { Feed } from '../../src/kit/types.ts';

let world: World;
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = await demoWorld();
});

const statuses = (desk: CareDesk) => {
  const record = desk.getState();
  return record.steps.map((s) => record.lastCheck?.results[s.id]?.status);
};

async function demo() {
  const made = makeDesk(world);
  expect((await made.desk.startDemo()).success).toBe(true);
  return made;
}

describe('the demo story', () => {
  it('saves three notices, plans three steps and asks once', async () => {
    const { desk, asked } = await demo();
    expect(desk.getState().receipts).toHaveLength(3);
    expect(desk.getState().steps).toHaveLength(DEMO_STEPS.length);
    expect(desk.getState().personName).toBe('Asha');
    expect(asked).toHaveLength(1);
    expect(asked[0]?.targets).toHaveLength(3);
    expect(isCareRecord(desk.getState())).toBe(true);
  });

  it('shows no change before the week passes', async () => {
    const { desk } = await demo();
    await desk.checkForCorrections();
    expect(statuses(desk)).toEqual(['unchanged', 'unchanged', 'unchanged']);
  });

  it('finds exactly the step the correction breaks', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    const report = await desk.checkForCorrections();
    expect(report.success).toBe(true);
    expect(statuses(desk)).toEqual(['action-needed', 'still-ok', 'unchanged']);
    // In whichever order the two sites answered.
    expect(Object.keys(desk.getState().corrections).sort()).toEqual([
      'benefits/application-deadline@1',
      'transit/ride-booking-notice@1',
    ]);
  });

  it('clears the flag once the visitor re-plans', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    const [first] = desk.getState().steps;
    const updated = await desk.updateStep(first?.id ?? '', { actOn: '2027-03-01' });
    expect(updated.success).toBe(true);
    expect(statuses(desk)[0]).toBe('unchanged');
    expect(desk.getState().steps[0]?.receiptId).toBe('benefits/application-deadline@2');
  });
});

describe('starting the demo again', () => {
  const stepless = async () => {
    const made = await demo();
    for (const step of made.desk.getState().steps) made.desk.removeStep(step.id);
    return made;
  };

  it('accepts the same publisher with a shorter history', async () => {
    const { desk } = await stepless();
    const first = desk.getState().pins.benefits;
    desk.advanceWeek();
    await desk.readNotices('benefits');
    // The pin has moved past the history the demo starts from.
    expect(desk.getState().pins.benefits?.sequence).toBeGreaterThan(first?.sequence ?? 0);
    expect((await desk.startDemo()).success).toBe(true);
    expect(desk.getState().pins.benefits).toEqual(first);
  });

  it('still refuses a feed signed with another key', async () => {
    const { desk } = await stepless();
    const pinned = desk.getState().pins.benefits;
    world.web.files[`${BASE.benefits}errata.json`] = await makeFeed(
      'wrenfield-aging',
      await newKey(),
      deadline('2027-03-26'),
    );
    const result = await desk.startDemo();
    expect(result).toMatchObject({ success: false, code: 'untrusted-key' });
    expect(desk.getState().pins.benefits).toEqual(pinned);
  });
});

describe('consent', () => {
  it('contacts nobody when the visitor says no', async () => {
    const { desk } = makeDesk(world, { answers: ['deny'] });
    const result = await desk.startDemo();
    expect(result).toMatchObject({ success: false, code: 'declined' });
    expect(world.web.requested).toEqual([]);
  });

  it('asks again for each contact after "once"', async () => {
    const { desk, asked } = makeDesk(world, { answers: ['once', 'once'] });
    await desk.readNotices('benefits');
    await desk.readNotices('benefits');
    expect(asked).toHaveLength(2);
  });
});

describe('failures are never reported as fine', () => {
  it('marks a step unverifiable when its publisher is offline', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    delete world.web.files[`${BASE.benefits}errata.week-later.json`];
    const report = await desk.checkForCorrections();
    expect(statuses(desk)[0]).toBe('unverifiable');
    expect(report.success && report.data.problems.map((p) => p.publisherName)).toEqual([
      'Wrenfield Aging Services',
    ]);
  });

  it('refuses a publisher that rewrites its history', async () => {
    const { desk } = await demo();
    const rewritten = await makeFeed('wrenfield-aging', world.keys.benefits!, deadline('2027-09-01'));
    world.web.files[`${BASE.benefits}errata.json`] = rewritten;
    await desk.checkForCorrections();
    expect(statuses(desk)[0]).toBe('unverifiable');
    expect(desk.getState().lastCheck?.problems[0]?.message).toContain('older history');
  });

  it('refuses a publisher whose key changed', async () => {
    const { desk } = await demo();
    const stranger = await newKey();
    const source = world.web.files[`${BASE.benefits}errata.json`] as Feed;
    const hijack = await makeFeed(
      source.publisher.id,
      stranger,
      deadline('2027-09-01'),
      deadline('2027-10-01', 'b'),
    );
    world.web.files[`${BASE.benefits}errata.json`] = await extend(
      hijack,
      stranger,
      correction(deadline('2027-11-01')),
    );
    await desk.checkForCorrections();
    expect(statuses(desk)[0]).toBe('unverifiable');
  });

  it('warns when a publisher has not refreshed its feed in time', async () => {
    const { desk } = await demo();
    const fresh = await desk.checkForCorrections();
    expect(fresh.success && fresh.data.stale).toEqual([]);

    const key = world.keys.clinic!;
    const source = world.web.files[`${BASE.clinic}errata.json`] as Feed;
    const next = await appendEntry(source, { type: 'publish', ...deadline('2027-05-01', 'late') }, key, {
      issuedAt: '2026-06-01T00:00:00.000Z',
      validUntil: '2026-07-01T00:00:00.000Z',
    });
    if (!next.success) throw new Error(next.error);
    world.web.files[`${BASE.clinic}errata.json`] = next.data;
    const report = await desk.checkForCorrections();
    expect(report.success && report.data.stale).toEqual(['Cedar Grove Family Clinic']);
  });

  it('judges a notice corrected twice by its latest text', async () => {
    const { desk } = await demo();
    const url = `${BASE.benefits}errata.json`;
    world.web.files[url] = await extend(
      world.web.files[url] as Feed,
      world.keys.benefits!,
      correction(deadline('2027-03-05')),
      correction(deadline('2027-04-30'), 'Extended again.'),
    );
    await desk.checkForCorrections();
    expect(statuses(desk)[0]).toBe('still-ok');
    expect(desk.getState().corrections['benefits/application-deadline@1']).toMatchObject({
      version: 3,
      change: { reason: 'Extended again.' },
    });
  });

  it('says there is nothing to check before anything is saved', async () => {
    const { desk } = makeDesk(world);
    await expect(desk.checkForCorrections()).resolves.toMatchObject({
      success: false,
      code: 'nothing-saved',
    });
  });

  it('refuses the forged demo file', async () => {
    const { desk } = makeDesk(world);
    const result = await desk.testForgedFeed();
    expect(result.success && result.data).toMatch(/^Refused:/);
    expect(desk.getState().pins).toEqual({});
  });

  it('reports a forged-file test that could not run', async () => {
    delete world.web.files[`${BASE.benefits}errata.forged.json`];
    const { desk } = makeDesk(world);
    await expect(desk.testForgedFeed()).resolves.toMatchObject({ success: false, code: 'offline' });
  });

  it('discards a check that was running when the record was reset', async () => {
    const { desk } = await demo();
    const running = desk.checkForCorrections();
    desk.reset();
    await expect(running).resolves.toMatchObject({ success: false });
    expect(desk.getState()).toEqual(emptyRecord());
  });
});

describe('work that overlaps a change of record', () => {
  it('saves nothing when reset happens during a save', async () => {
    const { desk } = makeDesk(world);
    const saving = desk.saveNotice('benefits', 'application-deadline');
    desk.reset();
    await expect(saving).resolves.toMatchObject({ success: false, code: 'superseded' });
    expect(desk.getState()).toEqual(emptyRecord());
  });

  it('drops a read that started before the week passed', async () => {
    const { desk } = await demo();
    const reading = desk.readNotices('benefits');
    desk.advanceWeek();
    await expect(reading).resolves.toMatchObject({ success: false, code: 'superseded' });
  });

  it('never moves a pin backwards', async () => {
    const { desk } = await demo();
    const honest = desk.getState().pins.benefits;
    // A second copy of the desk record, as a slower parallel read would see it.
    await Promise.all([desk.readNotices('benefits'), desk.readNotices('benefits')]);
    expect(desk.getState().pins.benefits).toEqual(honest);
  });

  it('keeps the pin after the publisher serves an older copy', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    const newest = desk.getState().pins.benefits?.sequence;
    world.web.files[`${BASE.benefits}errata.week-later.json`] =
      world.web.files[`${BASE.benefits}errata.json`];
    await expect(desk.readNotices('benefits')).resolves.toMatchObject({ success: false, code: 'rollback' });
    expect(desk.getState().pins.benefits?.sequence).toBe(newest);
  });
});

describe('the visitor adding their own', () => {
  it('saves a notice, adds a step and removes it', async () => {
    const { desk } = makeDesk(world);
    await desk.saveNotice('benefits', 'application-deadline');
    const added = desk.addStep({
      title: '  Apply  ',
      publisherKey: 'benefits',
      noticeId: 'application-deadline',
      actOn: '2027-02-01',
    });
    expect(added).toMatchObject({ success: true });
    expect(desk.getState().steps[0]?.title).toBe('Apply');
    desk.removeStep('step-1');
    expect(desk.getState().steps).toEqual([]);
  });

  it('keeps one copy when the same version is saved twice', async () => {
    const { desk } = makeDesk(world);
    await desk.saveNotice('benefits', 'application-deadline');
    await desk.saveNotice('benefits', 'application-deadline');
    expect(desk.getState().receipts).toHaveLength(1);
  });

  it('says what is wrong with bad input', async () => {
    const { desk } = makeDesk(world);
    const step = { title: 'x', publisherKey: 'transit', noticeId: 'ride-booking-notice' };
    expect(desk.addStep(step)).toMatchObject({ success: false, code: 'unknown-notice' });
    await desk.saveNotice('transit', 'ride-booking-notice');
    expect(desk.addStep(step)).toMatchObject({ success: false, code: 'invalid' });
    expect(desk.addStep({ ...step, actOn: '2027-03-09', eventOn: '2027-03-01' })).toMatchObject({
      success: false,
    });
    expect(desk.addStep({ ...step, title: '  ' })).toMatchObject({ success: false, code: 'invalid' });
    await expect(desk.saveNotice('transit', 'nope')).resolves.toMatchObject({ code: 'unknown-notice' });
    await expect(desk.saveNotice('nobody', 'x')).resolves.toMatchObject({ code: 'unknown-publisher' });
    await expect(desk.updateStep('nope', {})).resolves.toMatchObject({ code: 'unknown-step' });
  });

  it('will not save a withdrawn notice', async () => {
    const source = world.web.files[`${BASE.benefits}errata.json`] as Feed;
    world.web.files[`${BASE.benefits}errata.json`] = await extend(source, world.keys.benefits!, {
      type: 'retract',
      noticeId: 'application-deadline',
      reason: 'Ended.',
      severity: 'urgent',
    });
    const { desk } = makeDesk(world);
    await expect(desk.saveNotice('benefits', 'application-deadline')).resolves.toMatchObject({
      success: false,
    });
  });

  it('follows any site that publishes a feed, once', async () => {
    world.web.files['https://other.example/errata.json'] = await makeFeed(
      'other',
      await newKey(),
      deadline('2027-05-01'),
    );
    const { desk } = makeDesk(world);
    const followed = await desk.followSite('https://other.example/index.html');
    expect(followed.success && followed.data.name).toBe('other.example (calls itself "Publisher other")');
    await desk.followSite('https://other.example/');
    expect(desk.getState().followed).toHaveLength(1);
    await expect(
      desk.saveNotice('site:https://other.example/', 'application-deadline'),
    ).resolves.toMatchObject({
      success: true,
    });
    await expect(desk.followSite('ftp://x')).resolves.toMatchObject({ code: 'bad-url' });
    await expect(desk.followSite('https://missing.example/')).resolves.toMatchObject({ code: 'offline' });
  });

  it('keeps the name short and exports the record', () => {
    const { desk } = makeDesk(world);
    desk.setPersonName('x'.repeat(90));
    expect(desk.getState().personName).toHaveLength(60);
    expect(desk.privateTerms()).toHaveLength(1);
    expect(JSON.parse(desk.exportRecord())).toEqual(desk.getState());
  });
});

describe('storage', () => {
  it('restores the record on the next visit and tells listeners', async () => {
    const storage = memoryStorage();
    const first = makeDesk(world, { storage });
    const listener = vi.fn();
    const stop = first.desk.subscribe(listener);
    await first.desk.startDemo();
    expect(listener).toHaveBeenCalled();
    stop();
    const second = makeDesk(world, { storage }).desk;
    expect(second.getState().steps).toHaveLength(3);
    expect(second.recovered).toBe(false);
    first.desk.reset();
    second.reload();
    expect(second.getState()).toEqual(emptyRecord());
  });

  it.each(['{not json', '{"schema":2}', JSON.stringify({ ...emptyRecord(), steps: [{ id: 1 }] })])(
    'keeps unreadable data aside and starts again: %s',
    (saved) => {
      const storage = memoryStorage();
      storage.setItem(STORAGE_KEY, saved);
      const loaded = new RecordStore(storage).load();
      expect(loaded).toEqual({ record: emptyRecord(), recovered: true });
      expect(storage.getItem(`${STORAGE_KEY}.unreadable`)).toBe(saved);
    },
  );

  it('keeps working when the browser refuses to store', () => {
    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    const { desk } = makeDesk(world, { storage: full });
    desk.setPersonName('A');
    expect(desk.storageFailed).toBe(true);
    expect(desk.getState().personName).toBe('A');
  });

  it('falls back to memory when localStorage is blocked', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const storage = browserStorage();
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
    storage.removeItem('k');
    expect(storage.getItem('k')).toBeNull();
    const real = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    vi.stubGlobal('localStorage', real);
    expect(browserStorage()).toBe(real);
    vi.unstubAllGlobals();
  });

  it('rejects a damaged check report', () => {
    expect(isCareRecord({ ...emptyRecord(), lastCheck: { checkedAt: 1 } })).toBe(false);
  });
});

describe('buildCheck', () => {
  const base = { title: 't', publisherKey: 'p', noticeId: 'n' };
  it('matches the rule to the kind of notice', () => {
    const items = { kind: 'required-items' as const, value: { items: ['ID'] } };
    expect(buildCheck(items as never, { ...base, have: ['ID'] })).toMatchObject({ success: true });
    expect(buildCheck(items as never, base)).toMatchObject({ data: { have: [] } });
    expect(buildCheck(items as never, { ...base, have: [''] })).toMatchObject({ success: false });
    expect(buildCheck({ kind: 'text' } as never, base)).toMatchObject({ data: { kind: 'text' } });
    expect(buildCheck({ kind: 'deadline' } as never, { ...base, actOn: '2027-02-30' })).toMatchObject({
      success: false,
    });
  });
});
