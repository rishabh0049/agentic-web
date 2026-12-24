import { timesFrom } from '../../src/kit/cli.ts';
import { generateKeyPair, type PrivateKeyJwk } from '../../src/kit/crypto.ts';
import { appendEntry, createFeed } from '../../src/kit/feed.ts';
import { ok, fail } from '../../src/kit/result.ts';
import type { EntryBody, Feed, NoticeDraft } from '../../src/kit/types.ts';
import type { JsonFetcher } from '../../src/shared/safe-fetch.ts';

export const NOW = new Date('2027-01-01T00:00:00.000Z');
export const times = () => timesFrom(NOW, 180);

export type Change = Exclude<EntryBody, { type: 'rotate-key' }>;

export async function newKey(): Promise<PrivateKeyJwk> {
  return (await generateKeyPair()).privateKey;
}

export async function extend(feed: Feed, key: PrivateKeyJwk, ...changes: Change[]): Promise<Feed> {
  let current = feed;
  for (const change of changes) {
    const next = await appendEntry(current, change, key, times());
    if (!next.success) throw new Error(next.error);
    current = next.data;
  }
  return current;
}

export async function makeFeed(id: string, key: PrivateKeyJwk, ...drafts: NoticeDraft[]): Promise<Feed> {
  const empty = await createFeed({ id, name: `Publisher ${id}` }, key, times());
  return extend(empty, key, ...drafts.map((draft): Change => ({ type: 'publish', ...draft })));
}

export const deadline = (date: string, noticeId = 'application-deadline'): NoticeDraft => ({
  noticeId,
  title: 'Application deadline',
  statement: `Applications close on ${date}.`,
  kind: 'deadline',
  value: { date },
});

export const leadTime = (days: number, noticeId = 'ride-booking-notice'): NoticeDraft => ({
  noticeId,
  title: 'Booking notice',
  statement: `Book ${days} days ahead.`,
  kind: 'lead-time',
  value: { days },
});

export const itemList = (items: string[], noticeId = 'visit-documents'): NoticeDraft => ({
  noticeId,
  title: 'What to bring',
  statement: `Bring ${items.join(', ')}.`,
  kind: 'required-items',
  value: { items },
});

export const correction = (draft: NoticeDraft, reason = 'It changed.'): Change => ({
  type: 'correct',
  ...draft,
  reason,
  severity: 'important',
});

/** A fetcher that serves in-memory files by URL, and can be changed between calls. */
export function fakeWeb(files: Record<string, unknown>) {
  const requested: string[] = [];
  const fetcher: JsonFetcher = (url) => {
    requested.push(url);
    return Promise.resolve(
      Object.hasOwn(files, url)
        ? ok(structuredClone(files[url]))
        : fail('offline' as const, 'The site could not be reached.'),
    );
  };
  return { files, fetcher, requested };
}
