/** A feed's history read as "it said this, now it says that". */
import type { VerifiedFeed } from './feed.ts';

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

/** Every correction and withdrawal, newest first. */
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
