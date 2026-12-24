/**
 * What the browser publishing page does, without the page. It produces the same files as
 * the command line. The signing key stays in memory and in the file the publisher keeps.
 */
import { feedCalendar } from '../../../src/kit/calendar.ts';
import { generateKeyPair, samePublicKey, type PrivateKeyJwk } from '../../../src/kit/crypto.ts';
import { appendEntry, createFeed, refreshFeed, verifyFeed, type FeedTimes } from '../../../src/kit/feed.ts';
import { fail, ok, type Result } from '../../../src/kit/result.ts';
import type { EntryBody, Feed, NoticeContent, NoticeKind, Severity } from '../../../src/kit/types.ts';
import { isNoticeId } from '../../../src/kit/validate.ts';

const VALID_DAYS = 180;

export interface Studio {
  feed: Feed;
  key: PrivateKeyJwk;
}

export type StudioResult = Result<Studio, 'invalid'>;

export interface NoticeForm {
  title: string;
  statement: string;
  kind: NoticeKind;
  date: string;
  days: string;
  /** One item per line. */
  items: string;
  reason: string;
  severity: Severity;
}

export const EMPTY_FORM: NoticeForm = {
  title: '',
  statement: '',
  kind: 'deadline',
  date: '',
  days: '',
  items: '',
  reason: '',
  severity: 'important',
};

const times = (now: Date): FeedTimes => ({
  issuedAt: now.toISOString(),
  validUntil: new Date(now.getTime() + VALID_DAYS * 86_400_000).toISOString(),
});

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** An identifier made from a name: lower case, digits and hyphens. */
export function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
}

function freeId(feed: Feed, title: string): string {
  const base = slug(title) || 'notice';
  const taken = new Set(feed.entries.flatMap((e) => (e.type === 'rotate-key' ? [] : [e.noticeId])));
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

function content(form: NoticeForm): NoticeContent {
  switch (form.kind) {
    case 'deadline':
      return { kind: 'deadline', value: { date: form.date } };
    case 'lead-time':
      return { kind: 'lead-time', value: { days: /^\d+$/.test(form.days.trim()) ? Number(form.days) : -1 } };
    case 'required-items':
      return {
        kind: 'required-items',
        value: { items: form.items.split('\n').map(oneLine).filter(Boolean) },
      };
    case 'text':
      return { kind: 'text', value: {} };
  }
}

export async function startStudio(id: string, name: string, now: Date): Promise<StudioResult> {
  if (!isNoticeId(id))
    return fail('invalid', 'The short name may use lower-case letters, digits and hyphens.');
  const { privateKey } = await generateKeyPair();
  const feed = await createFeed({ id, name: oneLine(name) }, privateKey, times(now));
  const checked = await verifyFeed(feed, { now });
  return checked.success ? ok({ feed, key: privateKey }) : fail('invalid', checked.error);
}

/** Continue with files made earlier, here or with the command line. */
export async function openStudio(feedText: string, keyText: string): Promise<StudioResult> {
  let feed: unknown;
  let key: Partial<PrivateKeyJwk> | null;
  try {
    feed = JSON.parse(feedText);
    key = JSON.parse(keyText) as Partial<PrivateKeyJwk> | null;
  } catch {
    return fail('invalid', 'Both files must be JSON: your errata.json and your key file.');
  }
  const checked = await verifyFeed(feed);
  if (!checked.success) return fail('invalid', checked.error);
  if (!key?.d || !key.x || !key.y || !samePublicKey((feed as Feed).key, key as PrivateKeyJwk)) {
    return fail('invalid', 'That key does not belong to this errata.json.');
  }
  return ok({ feed: feed as Feed, key: key as PrivateKeyJwk });
}

async function sign(studio: Studio, body: Exclude<EntryBody, { type: 'rotate-key' }>, now: Date) {
  const next = await appendEntry(studio.feed, body, studio.key, times(now));
  return next.success ? ok({ ...studio, feed: next.data }) : fail('invalid' as const, next.error);
}

/** Publish a new notice, or correct the one named by `noticeId`. */
export function saveNoticeEntry(
  studio: Studio,
  form: NoticeForm,
  noticeId: string | null,
  now: Date,
): Promise<StudioResult> {
  const draft = {
    noticeId: noticeId ?? freeId(studio.feed, form.title),
    title: oneLine(form.title),
    statement: oneLine(form.statement),
    ...content(form),
  };
  const body = noticeId
    ? { type: 'correct' as const, ...draft, reason: oneLine(form.reason), severity: form.severity }
    : { type: 'publish' as const, ...draft };
  return sign(studio, body, now);
}

export function withdrawNotice(studio: Studio, noticeId: string, reason: string, now: Date) {
  return sign(studio, { type: 'retract', noticeId, reason: oneLine(reason), severity: 'important' }, now);
}

/** Sign the same history again, so that readers know it is still current. */
export async function renew(studio: Studio, now: Date): Promise<StudioResult> {
  const next = await refreshFeed(studio.feed, studio.key, times(now));
  return next.success ? ok({ ...studio, feed: next.data }) : fail('invalid', next.error);
}

/** The files to download, with the names the command line gives them. */
export async function studioFiles({ feed, key }: Studio) {
  const checked = await verifyFeed(feed);
  if (!checked.success) throw new Error(checked.error);
  return {
    feed: { name: 'errata.json', text: `${JSON.stringify(feed, null, 2)}\n`, type: 'application/json' },
    calendar: { name: 'errata.ics', text: feedCalendar(checked.data), type: 'text/calendar' },
    key: {
      name: `${feed.publisher.id}.key.json`,
      text: `${JSON.stringify(key)}\n`,
      type: 'application/json',
    },
  };
}
