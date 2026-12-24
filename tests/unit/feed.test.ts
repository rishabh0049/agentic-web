import { beforeAll, describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

import { signText, type PrivateKeyJwk } from '../../src/kit/crypto.ts';
import {
  appendEntry,
  createFeed,
  feedSigningInput,
  replay,
  rotateKey,
  verifyFeed,
  ZERO_HASH,
} from '../../src/kit/feed.ts';
import type { Entry, Feed } from '../../src/kit/types.ts';
import { feedProblems, isNoticeId, isNoticeValue, LIMITS } from '../../src/kit/validate.ts';
import { correction, deadline, extend, itemList, leadTime, makeFeed, newKey, NOW, times } from './helpers.ts';

let key: PrivateKeyJwk;
let feed: Feed;
let corrected: Feed;

beforeAll(async () => {
  key = await newKey();
  feed = await makeFeed('county', key, deadline('2027-03-26'), leadTime(2));
  corrected = await extend(feed, key, correction(deadline('2027-03-05'), 'Funding closes early.'));
});

const check = (input: unknown, pin?: Parameters<typeof verifyFeed>[1]) =>
  verifyFeed(input, { now: NOW, ...pin });

async function pinOf(source: Feed) {
  const verified = await check(source);
  if (!verified.success) throw new Error(verified.error);
  return verified.data.pin;
}

async function code(input: unknown, options?: Parameters<typeof verifyFeed>[1]) {
  const result = await check(input, options);
  return result.success ? 'ok' : result.code;
}

describe('verifyFeed', () => {
  it('returns the current state of every notice', async () => {
    const result = await check(corrected);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.stale).toBe(false);
    expect(result.data.notices).toHaveLength(2);
    expect(result.data.notices[0]).toMatchObject({
      noticeId: 'application-deadline',
      version: 2,
      value: { date: '2027-03-05' },
      change: { reason: 'Funding closes early.', severity: 'important' },
    });
    expect(result.data.pin.sequence).toBe(3);
  });

  it('accepts an empty feed and pins the start of history', async () => {
    const empty = await createFeed({ id: 'new', name: 'New' }, key, times());
    expect((await pinOf(empty)).headHash).toBe(ZERO_HASH);
    expect(await code(feed, { pin: { ...(await pinOf(empty)), publisherId: 'county' } })).toBe('ok');
  });

  it('marks a feed stale after its own validity', async () => {
    const result = await verifyFeed(feed, { now: new Date('2028-01-01T00:00:00Z') });
    expect(result.success && result.data.stale).toBe(true);
  });

  it('refuses text edited after signing', async () => {
    const forged = structuredClone(feed);
    (forged.entries[0] as { statement: string }).statement = 'Applications never close.';
    expect(await code(forged)).toBe('bad-signature');
  });

  it('refuses any single edited character in the file', async () => {
    const text = JSON.stringify(corrected);
    await fc.assert(
      fc.property(fc.nat(text.length - 1), fc.constantFrom('A', '7', 'x'), async (at, replacement) => {
        fc.pre(text[at] !== replacement);
        let edited: unknown;
        try {
          edited = JSON.parse(text.slice(0, at) + replacement + text.slice(at + 1));
        } catch {
          return;
        }
        // Base64url has spare bits in its last character; an edit there can decode unchanged.
        fc.pre(JSON.stringify(edited) !== text && !/"signature":/.test(text.slice(at - 100, at)));
        expect(await code(edited)).not.toBe('ok');
      }),
      { numRuns: 150 },
    );
  });

  it('refuses a validly signed feed whose chain was cut', async () => {
    // Signed properly by the publisher's key, but an earlier entry was dropped.
    const [, second] = feed.entries;
    const { signature, ...body } = feed;
    const cut = { ...body, entries: [second as Entry] };
    const rebuilt = { ...cut, signature: await signText(key, feedSigningInput(cut)) };
    expect(rebuilt.signature).not.toBe(signature);
    expect(await code(rebuilt)).toBe('broken-chain');
  });

  it('refuses a feed from another publisher at the same address', async () => {
    const other = await makeFeed('someone-else', key, deadline('2027-03-26'), leadTime(2));
    expect(await code(other, { pin: await pinOf(feed) })).toBe('publisher-changed');
  });

  it('refuses an older history than the one already seen', async () => {
    expect(await code(feed, { pin: await pinOf(corrected) })).toBe('rollback');
  });

  it('refuses rewritten history of the same length or longer', async () => {
    const rewritten = await makeFeed('county', key, deadline('2027-05-01'), leadTime(2));
    expect(await code(rewritten, { pin: await pinOf(feed) })).toBe('history-rewritten');
  });

  it('accepts honest growth', async () => {
    expect(await code(corrected, { pin: await pinOf(feed) })).toBe('ok');
  });

  it('refuses the same history signed by a different key', async () => {
    const stranger = await newKey();
    const hijacked = await makeFeed('county', stranger, deadline('2027-03-26'), leadTime(2));
    expect(await code(hijacked, { pin: await pinOf(feed) })).toBe('untrusted-key');
    // A first-time reader has no earlier key to compare with. That is the limit of pinning.
    expect(await code(hijacked)).toBe('ok');
  });

  it('follows a key rotation signed by the old key', async () => {
    const next = await newKey();
    const rotated = await rotateKey(feed, key, next, times());
    expect(rotated.success).toBe(true);
    if (!rotated.success) return;
    expect(await code(rotated.data, { pin: await pinOf(feed) })).toBe('ok');
    const after = await extend(rotated.data, next, correction(leadTime(3)));
    expect(await code(after, { pin: await pinOf(feed) })).toBe('ok');
    expect(await code(after)).toBe('ok');
  });

  it('refuses a rotation endorsed by the wrong key', async () => {
    const wrong = await newKey();
    const rotated = await rotateKey(feed, key, await newKey(), times());
    if (!rotated.success) throw new Error(rotated.error);
    const pin = {
      ...(await pinOf(feed)),
      key: { ...(await pinOf(feed)).key, ...{ x: wrong.x, y: wrong.y } },
    };
    expect(await code(rotated.data, { pin })).toBe('untrusted-key');
  });

  it('will not rotate or append with a key that does not own the feed', async () => {
    const stranger = await newKey();
    const appended = await appendEntry(feed, correction(leadTime(9)), stranger, times());
    expect(appended).toMatchObject({ success: false, code: 'untrusted-key' });
    await expect(rotateKey(feed, stranger, await newKey(), times())).resolves.toMatchObject({
      success: false,
    });
  });

  it.each([
    ['publishing the same notice twice', { type: 'publish' as const, ...deadline('2027-04-01') }],
    ['correcting an unknown notice', correction(deadline('2027-04-01', 'nothing'))],
    ['changing the kind of a notice', correction(leadTime(1, 'application-deadline'))],
    [
      'withdrawing an unknown notice',
      { type: 'retract' as const, noticeId: 'nothing', reason: 'x', severity: 'info' as const },
    ],
  ])('refuses %s', async (_name, change) => {
    await expect(appendEntry(feed, change, key, times())).resolves.toMatchObject({
      success: false,
      code: 'bad-history',
    });
  });

  it('allows one withdrawal and nothing after it', async () => {
    const gone = await extend(feed, key, {
      type: 'retract',
      noticeId: 'application-deadline',
      reason: 'The grant ended.',
      severity: 'urgent',
    });
    const result = await check(gone);
    expect(result.success && result.data.notices[0]).toMatchObject({ retracted: true, version: 2 });
    await expect(appendEntry(gone, correction(deadline('2027-05-01')), key, times())).resolves.toMatchObject({
      success: false,
    });
  });

  it('rejects impossible histories in replay', () => {
    const base = { sequence: 1, issuedAt: NOW.toISOString(), previousHash: ZERO_HASH, hash: ZERO_HASH };
    const orphan: Entry = {
      ...base,
      ...(correction(deadline('2027-01-01')) as Extract<Entry, { type: 'correct' }>),
    };
    expect(replay([orphan]).success).toBe(false);
  });
});

describe('feed shape', () => {
  const broken = (change: (draft: Record<string, any>) => void) => {
    const copy = structuredClone(corrected) as unknown as Record<string, any>;
    change(copy);
    return feedProblems(copy);
  };

  it('accepts a good feed', () => {
    expect(feedProblems(corrected)).toEqual([]);
  });

  it.each([
    ['not an object', null],
    ['an array', []],
    ['missing fields', { errata: '1' }],
  ])('rejects %s', async (_name, input) => {
    expect(await code(input)).toBe('bad-shape');
  });

  it.each<[string, (f: Record<string, any>) => void]>([
    ['an extra field, which would be unsigned', (f) => (f.note = 'x')],
    ['another version', (f) => (f.errata = '2')],
    ['a publisher id with spaces', (f) => (f.publisher.id = 'A B')],
    ['a private key in place of a public one', (f) => (f.key.d = 'AAAA')],
    ['a bad date', (f) => (f.issuedAt = 'soon')],
    ['a bad validUntil', (f) => (f.validUntil = 5)],
    ['a bad signature field', (f) => (f.signature = '!')],
    ['too many entries', (f) => (f.entries = new Array(LIMITS.entries + 1).fill(f.entries[0]))],
    ['an unknown entry type', (f) => (f.entries[0].type = 'edit')],
    ['a prototype key as type', (f) => (f.entries[0].type = 'toString')],
    ['a non-object entry', (f) => (f.entries[0] = 'x')],
    ['an extra entry field', (f) => (f.entries[0].extra = 1)],
    ['a zero sequence', (f) => (f.entries[0].sequence = 0)],
    ['a bad entry date', (f) => (f.entries[0].issuedAt = 'x')],
    ['a bad previous hash', (f) => (f.entries[0].previousHash = 'x')],
    ['a bad hash', (f) => (f.entries[0].hash = 'x')],
    ['a bad notice id', (f) => (f.entries[0].noticeId = '../x')],
    ['a hidden character in a title', (f) => (f.entries[0].title = 'a‮b')],
    ['an oversized statement', (f) => (f.entries[0].statement = 'x'.repeat(LIMITS.statement + 1))],
    ['a value of the wrong kind', (f) => (f.entries[0].value = { days: 1 })],
    ['an empty reason', (f) => (f.entries[2].reason = ' ')],
    ['an unknown severity', (f) => (f.entries[2].severity = 'huge')],
  ])('rejects %s', (_name, change) => {
    expect(broken(change)).not.toEqual([]);
  });

  it('checks rotation entries too', async () => {
    const rotated = await rotateKey(feed, key, await newKey(), times());
    if (!rotated.success) throw new Error(rotated.error);
    const copy = structuredClone(rotated.data) as unknown as Record<string, any>;
    copy.entries[2].endorsement = '!';
    expect(feedProblems(copy)).not.toEqual([]);
    copy.entries[2].newKey = {};
    expect(feedProblems(copy)).not.toEqual([]);
  });

  it('checks each kind of value', () => {
    expect(isNoticeValue('text', {})).toBe(true);
    expect(isNoticeValue('lead-time', { days: 0 })).toBe(true);
    expect(isNoticeValue('lead-time', { days: -1 })).toBe(false);
    expect(isNoticeValue('lead-time', { days: 1.5 })).toBe(false);
    expect(isNoticeValue('required-items', { items: [] })).toBe(false);
    expect(isNoticeValue('required-items', itemList(['ID']).value)).toBe(true);
    expect(isNoticeValue('other', {})).toBe(false);
    expect(isNoticeValue('text', null)).toBe(false);
    expect(isNoticeId('a-1')).toBe(true);
    expect(isNoticeId('-a')).toBe(false);
  });
});
