/** A result must never be shown once it is no longer true. */
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

import { memoryStorage, STORAGE_KEY } from '../../sites/desk/src/care-store.ts';
import type { CareDesk } from '../../sites/desk/src/care-desk.ts';
import { run, timesFrom } from '../../src/kit/cli.ts';
import type { PrivateKeyJwk } from '../../src/kit/crypto.ts';
import { appendEntry, refreshFeed } from '../../src/kit/feed.ts';
import type { Feed } from '../../src/kit/types.ts';
import { findPrivateContent } from '../../src/shared/egress-guard.ts';
import { BASE, demoWorld, makeDesk, type World } from './desk-fixture.ts';
import { correction, deadline, extend, makeFeed, newKey, NOW } from './helpers.ts';

let world: World;
let desk: CareDesk;
let storage: ReturnType<typeof makeDesk>['storage'];
const url = `${BASE.benefits}errata.json`;

beforeEach(async () => {
  world = await demoWorld();
  ({ desk, storage } = makeDesk(world));
  expect(await desk.startDemo()).toMatchObject({ success: true });
});

const firstStep = () => desk.getState().steps[0]!;
const firstResult = () => desk.getState().lastCheck?.results[firstStep().id];

async function moveDeadline(date: string): Promise<void> {
  world.web.files[url] = await extend(
    world.web.files[url] as Feed,
    world.keys.benefits!,
    correction(deadline(date)),
  );
}

describe('results never outlive what they rest on', () => {
  it('does not call a step fine when the feed was not refreshed in time', async () => {
    const source = world.web.files[url] as Feed;
    const next = await appendEntry(
      source,
      { type: 'publish', ...deadline('2027-05-01', 'late') },
      world.keys.benefits!,
      { issuedAt: '2026-06-01T00:00:00.000Z', validUntil: '2026-07-01T00:00:00.000Z' },
    );
    if (!next.success) throw new Error(next.error);
    world.web.files[url] = next.data;
    await desk.checkForCorrections();
    expect(firstResult()?.status).toBe('unverifiable');
  });

  it('re-judges an earlier result as soon as a newer notice is read', async () => {
    await desk.checkForCorrections();
    expect(firstResult()?.status).toBe('unchanged');
    await moveDeadline('2027-03-05');
    await desk.readNotices('benefits');
    expect(firstResult()?.status).toBe('action-needed');
  });

  it('keeps a known correction when a later check fails', async () => {
    await moveDeadline('2027-03-05');
    await desk.checkForCorrections();
    delete world.web.files[url];
    await desk.checkForCorrections();
    expect(firstResult()?.status).toBe('action-needed');
    expect(Object.keys(desk.getState().corrections)).toHaveLength(1);
  });

  it('drops the result of a removed step', async () => {
    await desk.checkForCorrections();
    const { id } = firstStep();
    desk.removeStep(id);
    expect(desk.getState().lastCheck?.results[id]).toBeUndefined();
  });

  it('will not plan around a copy that is known to be out of date', async () => {
    await moveDeadline('2027-03-05');
    await desk.checkForCorrections();
    expect(
      desk.addStep({
        title: 'Again',
        publisherKey: 'benefits',
        noticeId: 'application-deadline',
        actOn: '2027-03-01',
      }),
    ).toMatchObject({ success: false });
  });

  it('refuses a date that has already passed', () => {
    const result = desk.addStep({
      title: 'Late',
      publisherKey: 'benefits',
      noticeId: 'application-deadline',
      actOn: '2020-01-01',
    });
    expect(result.success ? '' : result.error).toContain('passed');
  });
});

describe('nothing is lost or left behind', () => {
  it('keeps the record when the demo is refused', async () => {
    const refused = makeDesk(world, { storage, answers: ['deny'] }).desk;
    expect(await refused.startDemo()).toMatchObject({ success: false });
    expect(refused.getState().steps).toHaveLength(3);
  });

  it('deletes the copy that was set aside', () => {
    storage.setItem(`${STORAGE_KEY}.unreadable`, '{"personName":"Asha"');
    desk.reset();
    expect(storage.getItem(`${STORAGE_KEY}.unreadable`)).toBeNull();
  });

  it('can stop following a site', async () => {
    world.web.files['https://other.example/errata.json'] = await makeFeed(
      'other',
      await newKey(),
      deadline('2027-05-01'),
    );
    await desk.followSite('https://other.example/');
    await desk.saveNotice('site:https://other.example/', 'application-deadline');
    desk.unfollow('site:https://other.example/');
    expect(desk.getState().followed).toEqual([]);
    expect(desk.getState().receipts).toHaveLength(3);
  });
});

describe('publisher tools', () => {
  it('will not replace a feed that already exists', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'errata-'));
    const key = path.join(dir, 'key.json');
    const feed = path.join(dir, 'errata.json');
    const init = ['init', '--feed', feed, '--key', key, '--id', 'org', '--name', 'Org'];
    await run(['keygen', '--key', key]);
    expect(await run(init)).toMatchObject({ success: true });
    const before = await readFile(feed, 'utf8');
    expect(await run(init)).toMatchObject({ success: false });
    expect(await readFile(feed, 'utf8')).toBe(before);
  });

  it('will not sign a feed too large for readers to fetch', async () => {
    const long = 'x'.repeat(500);
    const key = await newKey();
    let feed = await makeFeed('big', key);
    let refused = false;
    for (let i = 0; i < 500 && !refused; i += 20) {
      for (let j = i; j < i + 20; j += 1) {
        const next = await appendEntry(
          feed,
          { type: 'publish', ...deadline('2027-05-01', `n${j}`), statement: long },
          key,
          { issuedAt: '2026-06-01T00:00:00.000Z', validUntil: '2027-07-01T00:00:00.000Z' },
        );
        if (!next.success) {
          refused = next.error.includes('larger');
          break;
        }
        feed = next.data;
      }
    }
    expect(refused).toBe(true);
    expect(JSON.stringify(feed, null, 2).length).toBeLessThanOrEqual(256 * 1024);
    // Every append verifies the whole feed, so building a large one is slow.
  }, 60_000);
});

describe('private-detail guard', () => {
  it.each(['Ring 555-0142', 'Jo needs a ride'])('stops: %s', (text) => {
    expect(findPrivateContent(text, ['Jo Li'])).not.toEqual([]);
  });
});

describe('state stays true', () => {
  let libraryKey: PrivateKeyJwk;

  async function follow() {
    libraryKey = await newKey();
    const base = 'https://library.example/';
    world.web.files[`${base}errata.json`] = await makeFeed('library', libraryKey, deadline('2027-03-26'));
    const followed = await desk.followSite(base);
    if (!followed.success) throw new Error(followed.error);
    expect(await desk.saveNotice(followed.data.key, 'application-deadline')).toMatchObject({ success: true });
    const added = desk.addStep({
      title: 'Renew',
      publisherKey: followed.data.key,
      noticeId: 'application-deadline',
      actOn: '2027-03-20',
    });
    if (!added.success) throw new Error(added.error);
    return { key: followed.data.key, stepId: added.data };
  }

  it('does not say "no change" after updating a step against an out-of-date feed', async () => {
    const { stepId } = await follow();
    await desk.checkForCorrections();
    const base = 'https://library.example/';
    const key = libraryKey;
    const served = world.web.files[`${base}errata.json`] as Feed;
    // The same history, whose promised validity has now passed.
    const expired = await refreshFeed(served, key, timesFrom(new Date('2020-01-01T00:00:00Z'), 1));
    if (!expired.success) throw new Error(expired.error);
    world.web.files[`${base}errata.json`] = expired.data;
    await desk.checkForCorrections();
    await expect(desk.updateStep(stepId, { actOn: '2027-03-19' })).resolves.toMatchObject({ success: true });
    expect(desk.getState().lastCheck?.results[stepId]?.status).toBe('unverifiable');
  });

  it('changes nothing when the new date is refused', async () => {
    const before = structuredClone(desk.getState());
    await expect(desk.updateStep(firstStep().id, { actOn: '2001-01-01' })).resolves.toMatchObject({
      success: false,
    });
    expect(desk.getState().receipts).toEqual(before.receipts);
    expect(desk.getState().steps).toEqual(before.steps);
  });

  it('keeps what a check found about followed sites when the demo week passes', async () => {
    const { stepId } = await follow();
    await desk.checkForCorrections();
    desk.advanceWeek();
    expect(Object.keys(desk.getState().lastCheck?.results ?? {})).toEqual([stepId]);
  });

  it('withdraws permissions when another tab deletes the record', async () => {
    const made = makeDesk(world, { storage, answers: ['session'] });
    let erased = 0;
    made.desk.onErase(() => (erased += 1));
    await made.desk.readNotices('benefits');
    desk.reset();
    made.desk.reload();
    expect(erased).toBe(1);
    await expect(made.desk.readNotices('benefits')).resolves.toMatchObject({ success: false });
  });

  it('warns at once when nothing can be kept', () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {},
    };
    expect(makeDesk(world, { storage: full }).desk.storageFailed).toBe(true);
    expect(makeDesk(world, { storage: { ...memoryStorage(), volatile: true } }).desk.storageFailed).toBe(
      true,
    );
  });

  it('starts the demo over when a publisher has a new history under the same key', async () => {
    const key = world.keys.benefits as PrivateKeyJwk;
    world.web.files[`${BASE.benefits}errata.json`] = await makeFeed(
      'wrenfield-aging',
      key,
      deadline('2027-04-30'),
    );
    await expect(desk.startDemo()).resolves.toMatchObject({ success: true });
  });

  it('does not start the demo over under new keys until the record is deleted', async () => {
    Object.assign(world.web.files, (await demoWorld()).web.files);
    await expect(desk.startDemo()).resolves.toMatchObject({ success: false, code: 'untrusted-key' });
    desk.reset();
    await expect(desk.startDemo()).resolves.toMatchObject({ success: true });
  });

  it('records no pin for a read that a reset overtook', async () => {
    const reading = desk.readNotices('benefits');
    desk.reset();
    await expect(reading).resolves.toMatchObject({ success: false, code: 'superseded' });
    expect(desk.getState().pins).toEqual({});
  });

  it('never moves a pin backwards when an older copy arrives late', async () => {
    const newer = world.web.files[`${BASE.benefits}errata.week-later.json`];
    const served = world.web.fetcher;
    let release = () => {};
    let calls = 0;
    const made = makeDesk({
      ...world,
      web: {
        ...world.web,
        fetcher: async (address) => {
          calls += 1;
          if (calls > 1) return served(address);
          const olderAnswer = await served(address);
          await new Promise<void>((resolve) => (release = resolve));
          return olderAnswer;
        },
      },
    });
    const slow = made.desk.readNotices('benefits');
    await expect.poll(() => calls).toBe(1);
    world.web.files[url] = newer;
    await made.desk.readNotices('benefits');
    const pinned = made.desk.getState().pins.benefits?.sequence;
    release();
    await slow;
    expect(made.desk.getState().pins.benefits?.sequence).toBe(pinned);
  });
});

describe('tools and filters', () => {
  it.each(['Can you help my brother?', 'Is it open in May?', 'Will it close 12/03/2027 - 14/03/2027?'])(
    'lets ordinary words through: %s',
    (text) => {
      expect(findPrivateContent(text, ['my mum', 'May Brown', 'Will Carter'])).toEqual([]);
    },
  );

  it('still stops the distinctive part of a name', () => {
    expect(findPrivateContent('Book for Brown', ['May Brown'])).not.toEqual([]);
  });

  it('rejects mistyped commands and numbers instead of guessing', async () => {
    await expect(run(['publsh'])).resolves.toMatchObject({ success: false });
    await expect(run(['verify', '--valid-days=-5'])).resolves.toMatchObject({ success: false });
    await expect(run(['help'])).resolves.toMatchObject({ success: true });
  });

  it('renews a feed without changing its history', async () => {
    const key = await newKey();
    const feed = await makeFeed('county', key, deadline('2027-03-26'));
    const renewed = await refreshFeed(feed, key, timesFrom(NOW, 400));
    expect(renewed.success && renewed.data.entries).toEqual(feed.entries);
    await expect(refreshFeed(feed, await newKey(), timesFrom(NOW, 1))).resolves.toMatchObject({
      success: false,
    });
  });
});
