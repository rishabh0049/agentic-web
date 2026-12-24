/** Hearing about changes, and keeping or restoring a record. */
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildCheck, type CareDesk } from '../../sites/desk/src/care-desk.ts';
import {
  emptyRecord,
  isCareRecord,
  type CareRecord,
  RecordStore,
  STORAGE_KEY,
  memoryStorage,
} from '../../sites/desk/src/care-store.ts';
import {
  openStudio,
  saveNoticeEntry,
  slug,
  startStudio,
  studioFiles,
  EMPTY_FORM,
  renew,
  withdrawNotice,
} from '../../sites/desk/src/publish-model.ts';
import { planCalendar } from '../../sites/desk/src/reminders.ts';
import { run, timesFrom } from '../../src/kit/cli.ts';
import { appendEntry, verifyFeed } from '../../src/kit/feed.ts';
import type { Feed } from '../../src/kit/types.ts';
import { BASE, demoWorld, makeDesk, type World } from './desk-fixture.ts';
import { deadline, leadTime, makeFeed, newKey, NOW } from './helpers.ts';

let world: World;
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = await demoWorld();
});

const ORIGINS = Object.values(BASE).map((base) => new URL(base).origin);
const statuses = (desk: CareDesk) =>
  desk.getState().steps.map((s) => desk.getState().lastCheck?.results[s.id]?.status);
/** The publisher's live file now says what the week-later file says. */
const correctLive = () => {
  for (const base of Object.values(BASE)) {
    world.web.files[`${base}errata.json`] = world.web.files[`${base}errata.week-later.json`];
  }
};

async function demo(answers?: ('once' | 'session' | 'deny')[]) {
  const made = makeDesk(world, answers ? { answers } : {});
  expect((await made.desk.startDemo()).success).toBe(true);
  return made;
}

describe('checking without being asked', () => {
  it('contacts nobody until the visitor turns it on', async () => {
    const { desk } = await demo();
    const before = world.web.requested.length;
    await expect(desk.checkForCorrections({ automatic: true })).resolves.toMatchObject({ success: false });
    expect(world.web.requested).toHaveLength(before);
  });

  it('then finds a correction with no question asked', async () => {
    const { desk, asked } = await demo(['once']);
    desk.setWatch(ORIGINS);
    correctLive();
    await expect(desk.checkForCorrections({ automatic: true })).resolves.toMatchObject({ success: true });
    expect(statuses(desk)).toEqual(['action-needed', 'still-ok', 'unchanged']);
    expect(asked).toHaveLength(1);
  });

  it('reads only the chosen organisations and leaves the other results alone', async () => {
    const { desk } = await demo();
    await desk.checkForCorrections();
    desk.setWatch([new URL(BASE.transit).origin]);
    correctLive();
    const before = world.web.requested.length;
    await desk.checkForCorrections({ automatic: true });
    expect(world.web.requested.slice(before)).toEqual([`${BASE.transit}errata.json`]);
    expect(statuses(desk)).toEqual(['unchanged', 'still-ok', 'unchanged']);
  });

  it('forgets the choice when the record is deleted', async () => {
    const { desk } = await demo();
    desk.setWatch(ORIGINS);
    desk.reset();
    expect(desk.getState().watch).toEqual([]);
  });

  it('reads a record saved before this choice existed', () => {
    const storage = memoryStorage();
    const old: Partial<CareRecord> = emptyRecord();
    delete old.watch;
    delete old.seen;
    storage.setItem(STORAGE_KEY, JSON.stringify(old));
    expect(new RecordStore(storage).load()).toEqual({ record: emptyRecord(), recovered: false });
    expect(isCareRecord({ ...emptyRecord(), watch: [1] })).toBe(false);
  });

  it('mentions a notice published after the visitor started relying, until dismissed', async () => {
    const base = 'https://other.example/';
    const url = `${base}errata.json`;
    const key = await newKey();
    world.web.files[url] = await makeFeed('other', key, deadline('2027-05-01'), leadTime(2));
    const { desk } = makeDesk(world);
    await desk.followSite(base);
    await desk.saveNotice(`site:${base}`, 'application-deadline');
    await desk.checkForCorrections();
    // Published before anything was saved, so it is not news.
    expect(desk.getState().lastCheck?.news).toEqual([]);

    const later = await appendEntry(
      world.web.files[url] as Feed,
      { type: 'publish', ...leadTime(3, 'closed-days'), title: 'Closed days' },
      key,
      timesFrom(new Date('2027-02-01T00:00:00.000Z'), 180),
    );
    if (!later.success) throw new Error(later.error);
    world.web.files[url] = later.data;
    await desk.checkForCorrections();
    const news = desk.getState().lastCheck?.news ?? [];
    expect(news.map((n) => n.title)).toEqual(['Closed days']);

    desk.dismissNews(news[0]!.id);
    await desk.checkForCorrections();
    expect(desk.getState().lastCheck?.news).toEqual([]);
  });
});

describe('a change that does not break the plan', () => {
  it('can be accepted, which rests the step on the new text', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    const ride = desk.getState().steps[1]!;
    await expect(desk.acknowledge(ride.id)).resolves.toMatchObject({ success: true });
    expect(statuses(desk)[1]).toBe('unchanged');
    await desk.checkForCorrections();
    expect(statuses(desk)[1]).toBe('unchanged');
  });

  it('cannot be used to wave away a broken step', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    await expect(desk.acknowledge(desk.getState().steps[0]!.id)).resolves.toMatchObject({ success: false });
    expect(statuses(desk)[0]).toBe('action-needed');
  });
});

describe('only what was shown can be accepted', () => {
  it('refuses a version published after the visitor last looked', async () => {
    const { desk } = await demo();
    desk.advanceWeek();
    await desk.checkForCorrections();
    const url = `${BASE.transit}errata.week-later.json`;
    const again = await appendEntry(
      world.web.files[url] as Feed,
      {
        type: 'correct',
        ...leadTime(4),
        title: 'Booking notice',
        reason: 'Again.',
        severity: 'info',
      },
      world.keys.transit!,
      timesFrom(new Date('2027-02-01T00:00:00.000Z'), 180),
    );
    if (!again.success) throw new Error(again.error);
    world.web.files[url] = again.data;
    const ride = desk.getState().steps[1]!;
    await expect(desk.acknowledge(ride.id)).resolves.toMatchObject({
      error: expect.stringContaining('changed again') as string,
    });
    expect(desk.getState().receipts.map((r) => r.version)).toEqual([1, 1, 1]);
  });
});

describe('a partial automatic check', () => {
  it('names the organisations it did not read', async () => {
    const { desk } = await demo();
    desk.setWatch([new URL(BASE.transit).origin]);
    await desk.checkForCorrections({ automatic: true });
    expect(desk.getState().lastCheck?.unread).toHaveLength(2);
  });
});

describe('removing a step', () => {
  it('can be undone, with its result', async () => {
    const { desk } = await demo();
    await desk.checkForCorrections();
    const before = desk.getState();
    for (const step of before.steps) {
      const removed = desk.removeStep(step.id)!;
      expect(desk.restoreStep(removed)).toBe(true);
    }
    expect(desk.getState().steps).toEqual(before.steps);
    expect(desk.getState().lastCheck).toEqual(before.lastCheck);
  });

  it('cannot be undone into a different record', async () => {
    const { desk } = await demo();
    const removed = desk.removeStep(desk.getState().steps[0]!.id)!;
    desk.reset();
    expect(desk.restoreStep(removed)).toBe(false);
    expect(desk.getState().steps).toEqual([]);
  });
});

describe('a date that misses the notice', () => {
  const step = { title: 't', publisherKey: 'benefits', noticeId: 'application-deadline' };

  it('is refused when the step is made, with the date that would work', async () => {
    const { desk } = makeDesk(world);
    await desk.saveNotice('benefits', 'application-deadline');
    expect(desk.addStep({ ...step, actOn: '2027-03-27' })).toMatchObject({
      success: false,
      error: 'The deadline is 26 Mar 2027. Choose that day or earlier.',
    });
    await desk.saveNotice('transit', 'ride-booking-notice');
    const ride = { title: 't', publisherKey: 'transit', noticeId: 'ride-booking-notice' };
    expect(desk.addStep({ ...ride, actOn: '2027-03-11', eventOn: '2027-03-12' })).toMatchObject({
      error: 'This needs 2 days of notice. Book by 10 Mar 2027.',
    });
  });

  it('says so when it is simply too late', () => {
    const notice = { kind: 'lead-time', value: { days: 5 } } as never;
    const result = buildCheck(notice, { ...step, actOn: '2027-03-01', eventOn: '2027-03-03' }, '2027-03-01');
    expect(result.success ? '' : result.error).toContain('too late');
  });
});

describe('restoring a downloaded record', () => {
  async function saved() {
    const { desk } = await demo();
    return { desk, text: desk.exportRecord() };
  }

  it('brings back the plan on another device', async () => {
    const { text } = await saved();
    const other = makeDesk(world);
    await expect(other.desk.restore(text)).resolves.toMatchObject({
      success: true,
      data: { steps: 3, skipped: 0 },
    });
    expect(other.asked).toHaveLength(1);
    expect(other.desk.getState().personName).toBe('Asha');
    expect(isCareRecord(other.desk.getState())).toBe(true);
    await other.desk.checkForCorrections();
    expect(statuses(other.desk)).toEqual(['unchanged', 'unchanged', 'unchanged']);
  });

  it('takes the words of a notice from the publisher, never from the file', async () => {
    const { text } = await saved();
    const edited = JSON.parse(text) as CareRecord;
    edited.receipts[0]!.statement = 'Applications never close.';
    Object.assign(edited.receipts[0]!, { value: { date: '2099-01-01' } });
    edited.receipts[0]!.publisherName = 'Somebody else';
    edited.watch = ['https://tracker.example'];
    const { desk } = makeDesk(world);
    await desk.restore(JSON.stringify(edited));
    expect(desk.getState().receipts[0]).toMatchObject({
      statement: 'Applications for the home support grant close on 26 March 2027.',
      publisherName: 'Wrenfield Aging Services',
    });
    // Permissions are given here, not imported.
    expect(desk.getState().watch).toEqual([]);
  });

  it('leaves out a notice the publisher never signed', async () => {
    const { text } = await saved();
    const edited = JSON.parse(text) as CareRecord;
    edited.receipts[0]!.entryHash = 'sha256-made-up';
    const { desk } = makeDesk(world);
    await expect(desk.restore(JSON.stringify(edited))).resolves.toMatchObject({
      data: { steps: 2, skipped: 1 },
    });
  });

  it('does not swap a record in use for part of a file', async () => {
    const { desk, text } = await saved();
    const current = desk.getState();
    delete world.web.files[`${BASE.clinic}errata.json`];
    await expect(desk.restore(text)).resolves.toMatchObject({ success: false });
    expect(desk.getState()).toBe(current);
  });

  it('keeps the current record when nothing can be confirmed or allowed', async () => {
    const { desk, text } = await saved();
    const current = desk.getState();
    await expect(desk.restore('{"schema":1}')).resolves.toMatchObject({ success: false });
    await expect(desk.restore('not json')).resolves.toMatchObject({ success: false });
    for (const url of Object.keys(world.web.files)) delete world.web.files[url];
    await expect(desk.restore(text)).resolves.toMatchObject({ success: false });
    expect(desk.getState()).toBe(current);
    const refused = makeDesk(world, { answers: ['deny'] });
    await expect(refused.desk.restore(text)).resolves.toMatchObject({ code: 'declined' });
  });

  it('rebuilds a followed site and names it by its address', async () => {
    const base = 'https://other.example/';
    world.web.files[`${base}errata.json`] = await makeFeed('other', await newKey(), deadline('2027-05-01'));
    const { desk } = makeDesk(world);
    await desk.followSite(base);
    await desk.saveNotice(`site:${base}`, 'application-deadline');
    const edited = JSON.parse(desk.exportRecord()) as CareRecord;
    edited.followed[0]!.name = 'Your bank';
    const restored = makeDesk(world);
    await restored.desk.restore(JSON.stringify(edited));
    expect(restored.desk.getState().followed[0]?.name).toBe('other.example (calls itself "Publisher other")');
  });

  it('shows at once what was corrected since the file was saved', async () => {
    const { text } = await saved();
    correctLive();
    const { desk } = makeDesk(world);
    await desk.restore(text);
    expect(statuses(desk)).toEqual(['action-needed', 'still-ok', 'unchanged']);
  });
});

describe('calendar reminders for a plan', () => {
  const options = { today: '2027-01-01', stamp: NOW.toISOString(), deskUrl: 'https://desk.example/' };

  it('reminds before each date and checks weekly until the last one', async () => {
    const { desk } = await demo();
    const calendar = planCalendar(desk.getState(), options)!;
    expect(calendar).toContain('DTSTART;VALUE=DATE:20270316');
    expect(calendar).toContain('DTSTART;VALUE=DATE:20270319');
    // The checklist step has no date, so the weekly check runs on past the last dated one.
    expect(calendar).toContain('RRULE:FREQ=WEEKLY;UNTIL=20270326');
  });

  it('never dates a reminder in the past', async () => {
    const { desk } = await demo();
    const calendar = planCalendar(desk.getState(), { ...options, today: '2027-03-18' })!;
    const starts = [...calendar.matchAll(/DTSTART;VALUE=DATE:(\d{8})/g)].map((m) => m[1]!);
    expect(starts.every((date) => date >= '20270318')).toBe(true);
    expect(calendar).not.toContain('Book the ride to the clinic');
  });

  it('judges a fictional organisation by its own calendar, not the real one', async () => {
    const { desk } = await demo();
    const calendar = planCalendar(desk.getState(), {
      ...options,
      today: '2030-01-01',
      todayFor: (key) => desk.calendarFor(key).today,
    });
    expect(calendar).toContain('DTSTART;VALUE=DATE:20270319');
  });

  it('has nothing to say about an empty plan', () => {
    expect(planCalendar(emptyRecord(), options)).toBeNull();
  });
});

describe('publishing without a command line', () => {
  const form = { ...EMPTY_FORM, title: 'Closing date', statement: 'Closes\n26 March.', date: '2027-03-26' };
  const unwrap = <T>(result: { success: true; data: T } | { success: false; error: string }) => {
    if (!result.success) throw new Error(result.error);
    return result.data;
  };

  it('makes a feed that readers accept, then corrects, withdraws and renews it', async () => {
    let studio = unwrap(await startStudio('county', 'County  Office', NOW));
    studio = unwrap(await saveNoticeEntry(studio, form, null, NOW));
    studio = unwrap(await saveNoticeEntry(studio, form, null, NOW));
    studio = unwrap(
      await saveNoticeEntry(studio, { ...form, date: '2027-03-05', reason: 'Early.' }, 'closing-date', NOW),
    );
    studio = unwrap(await withdrawNotice(studio, 'closing-date-2', 'Duplicate.', NOW));
    studio = unwrap(await renew(studio, new Date('2027-06-01T00:00:00Z')));
    const files = await studioFiles(studio);
    const verified = await verifyFeed(JSON.parse(files.feed.text));
    expect(verified.success && verified.data.notices).toMatchObject([
      { noticeId: 'closing-date', version: 2, statement: 'Closes 26 March.' },
      { noticeId: 'closing-date-2', retracted: true },
    ]);
    expect(files.calendar.text).toContain('BEGIN:VCALENDAR');
    expect(files.key.name).toBe('county.key.json');
    const reopened = unwrap(await openStudio(files.feed.text, files.key.text));
    expect(reopened.feed).toEqual(studio.feed);
  });

  it('refuses another key, bad files and bad values', async () => {
    const studio = unwrap(await startStudio('county', 'County', NOW));
    const other = unwrap(await startStudio('county', 'County', NOW));
    const { feed } = await studioFiles(studio);
    const { key } = await studioFiles(other);
    await expect(openStudio(feed.text, key.text)).resolves.toMatchObject({ success: false });
    await expect(openStudio('{', key.text)).resolves.toMatchObject({ success: false });
    await expect(openStudio(feed.text, 'null')).resolves.toMatchObject({ success: false });
    await expect(startStudio('Bad Name', 'x', NOW)).resolves.toMatchObject({ success: false });
    const bad = { ...form, kind: 'lead-time' as const, days: 'two' };
    await expect(saveNoticeEntry(studio, bad, null, NOW)).resolves.toMatchObject({ success: false });
    expect(slug('  Ünïcode — Title!! ')).toBe('unicode-title');
  });

  it('writes the calendar next to the feed from the command line too', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'errata-ics-'));
    const feed = path.join(dir, 'errata.json');
    const key = path.join(dir, 'a.key');
    await run(['keygen', '--key', key], NOW);
    await run(['init', '--feed', feed, '--key', key, '--id', 'org', '--name', 'Org'], NOW);
    await run(
      [
        'publish',
        '--feed',
        feed,
        '--key',
        key,
        '--notice',
        'd',
        '--title',
        'T',
        '--statement',
        'S',
        '--kind',
        'deadline',
        '--date',
        '2027-03-26',
      ],
      NOW,
    );
    await expect(readFile(path.join(dir, 'errata.ics'), 'utf8')).resolves.toContain(
      'DTSTART;VALUE=DATE:20270326',
    );
  });
});

describe('fixes from review', () => {
  it('lets a check in progress survive a routine write from another tab', async () => {
    const { desk, storage } = await demo();
    const other = makeDesk(world, { storage }).desk;
    const running = desk.checkForCorrections();
    await other.checkForCorrections();
    desk.reload();
    await expect(running).resolves.toMatchObject({ success: true });
  });

  it('drops work in progress when another tab deletes the record', async () => {
    const { desk, storage } = await demo();
    const running = desk.checkForCorrections();
    makeDesk(world, { storage }).desk.reset();
    desk.reload();
    await expect(running).resolves.toMatchObject({ success: false });
  });

  it('forgets an unused one-time approval when automatic checks are turned off', async () => {
    const { desk, consent, asked } = await demo(['once', 'once']);
    const origins = Object.values(BASE).map((base) => new URL(base).origin);
    desk.setWatch(origins);
    consent.grantOnce(origins[0]!);
    desk.setWatch([]);
    const before = asked.length;
    await desk.readNotices('benefits');
    expect(asked).toHaveLength(before + 1);
  });

  it('keeps a followed site with its own permission through unfollow and restore', async () => {
    const base = 'https://other.example/';
    world.web.files[`${base}errata.json`] = await makeFeed('other', await newKey(), deadline('2027-05-01'));
    const { desk } = makeDesk(world);
    expect(desk.alreadyRead(`site:${base}`)).toBeNull();
    await desk.followSite(base);
    expect(desk.alreadyRead(`site:${base}`)?.feed.notices).toHaveLength(1);
    await desk.saveNotice(`site:${base}`, 'application-deadline');
    const text = desk.exportRecord();
    desk.setWatch(['https://other.example']);
    await expect(desk.restore(text)).resolves.toMatchObject({ success: true });
    expect(desk.getState().watch).toEqual(['https://other.example']);
    desk.unfollow(`site:${base}`);
    expect(desk.getState().watch).toEqual([]);
  });
});
