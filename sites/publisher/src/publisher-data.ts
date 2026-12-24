/** A publisher reads its own feed through the same verification every visitor uses. */
import { verifyFeed, type VerifiedFeed } from '../../../src/kit/feed.ts';
import { fail, ok, type Result } from '../../../src/kit/result.ts';
import { demoClock, type Phase } from '../../../src/shared/demo-calendar.ts';
import type { ActionDefinition } from '../../../src/shared/runtime-types.ts';
import type { JsonFetcher } from '../../../src/shared/safe-fetch.ts';

export type AsOf = Phase;

export interface Correction {
  noticeId: string;
  title: string;
  issuedAt: string;
  before: string;
  /** Null when the notice was withdrawn. */
  after: string | null;
  reason: string;
  severity: string;
}

export async function readOwnFeed(
  siteBase: string,
  asOf: AsOf,
  fetcher: JsonFetcher,
  demoDate: string,
): Promise<Result<VerifiedFeed, 'unavailable'>> {
  const file = asOf === 'week-later' ? 'errata.week-later.json' : 'errata.json';
  const fetched = await fetcher(new URL(file, siteBase).href);
  if (!fetched.success) return fail('unavailable', fetched.error);
  const verified = await verifyFeed(fetched.data, { now: demoClock(demoDate, asOf) });
  return verified.success ? ok(verified.data) : fail('unavailable', verified.error);
}

export function correctionsOf(feed: VerifiedFeed): Correction[] {
  const latest = new Map<string, { title: string; statement: string }>();
  const corrections: Correction[] = [];
  for (const entry of feed.entries) {
    if (entry.type === 'rotate-key') continue;
    const previous = latest.get(entry.noticeId);
    if (entry.type !== 'publish' && previous) {
      corrections.push({
        noticeId: entry.noticeId,
        title: previous.title,
        issuedAt: entry.issuedAt,
        before: previous.statement,
        after: entry.type === 'retract' ? null : entry.statement,
        reason: entry.reason,
        severity: entry.severity,
      });
    }
    if (entry.type !== 'retract')
      latest.set(entry.noticeId, { title: entry.title, statement: entry.statement });
  }
  return corrections.reverse();
}

const asOfSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    asOf: {
      type: 'string',
      enum: ['now', 'week-later'],
      description: 'Leave out for today. Use week-later only when the request says "a week later".',
    },
  },
};

const asOf = (value: unknown): AsOf => (value === 'week-later' ? 'week-later' : 'now');

/** The two reads this organisation offers, on its own page and to other agent sites. */
export function publisherActions(
  siteBase: string,
  fetcher: JsonFetcher,
  shared: boolean,
  demoDate: string,
): ActionDefinition[] {
  const reach = shared ? { availability: 'bridge' as const, callerOrigins: ['*'] } : {};
  const read = async (when: unknown, pick: (feed: VerifiedFeed) => object) => {
    const feed = await readOwnFeed(siteBase, asOf(when), fetcher, demoDate);
    return feed.success
      ? { ok: true, stale: feed.data.stale, ...pick(feed.data) }
      : { ok: false, reason: feed.error };
  };
  return [
    {
      name: 'get_notices',
      description:
        "Read this organisation's current signed notices: id, version, statement and value. Use it before stating any date or rule.",
      effect: 'read',
      ...reach,
      inputSchema: asOfSchema,
      execute: (args) =>
        read(args.asOf, (feed) => ({
          notices: feed.notices.map((n) => ({
            noticeId: n.noticeId,
            version: n.version,
            withdrawn: n.retracted,
            title: n.title,
            statement: n.statement,
            value: n.value,
          })),
        })),
    },
    {
      name: 'get_corrections',
      description:
        'Read what this organisation has corrected or withdrawn, with the old text, new text and reason.',
      effect: 'read',
      ...reach,
      inputSchema: asOfSchema,
      execute: (args) => read(args.asOf, (feed) => ({ corrections: correctionsOf(feed) })),
    },
  ];
}
