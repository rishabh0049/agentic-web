/**
 * The link from an organisation's page to the Care Desk: "watch this date for me". It only
 * fills in a question the visitor then answers, and everything in it is checked again.
 */
import { isIsoDate } from '../kit/dates.ts';
import { isSafeText } from '../kit/text.ts';
import { LIMITS } from '../kit/validate.ts';
import type { PublisherKey, PublisherSite } from './site-config.ts';

export interface Watched {
  publisher: PublisherKey;
  noticeId: string;
  title: string;
  actOn: string;
  eventOn: string;
  have: string[];
}

const PREFIX = '#watch=';

export function watchLink(deskUrl: string, watched: Watched): string {
  return `${deskUrl}${PREFIX}${encodeURIComponent(JSON.stringify(watched))}`;
}

const isDate = (value: unknown): value is string => value === '' || isIsoDate(value);

/** Null unless the whole link is well formed and names a publisher the desk already knows. */
export function parseWatchLink(hash: string, publishers: PublisherSite[]): Watched | null {
  if (!hash.startsWith(PREFIX) || hash.length > 4000) return null;
  let data: unknown;
  try {
    data = JSON.parse(decodeURIComponent(hash.slice(PREFIX.length)));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { publisher, noticeId, title, actOn, eventOn, have } = data as Record<string, unknown>;
  const site = publishers.find((p) => p.key === publisher);
  if (!site || typeof noticeId !== 'string' || !site.noticeIds.includes(noticeId)) return null;
  if (!isSafeText(title, LIMITS.title) || !isDate(actOn) || !isDate(eventOn)) return null;
  if (
    !Array.isArray(have) ||
    have.length > LIMITS.items ||
    !have.every((item) => isSafeText(item, LIMITS.item))
  )
    return null;
  return { publisher: site.key, noticeId, title, actOn, eventOn, have };
}
