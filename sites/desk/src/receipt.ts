/** A receipt is only ever built from a notice in a verified feed, never from typed or loaded text. */
import type { NoticeState } from '../../../src/kit/feed.ts';
import type { NoticeContent } from '../../../src/kit/types.ts';
import type { Receipt } from './care-store.ts';

/** Copy kind and value together, so that they stay one matched member of the union. */
function contentOf(source: NoticeContent): NoticeContent {
  switch (source.kind) {
    case 'deadline':
      return { kind: source.kind, value: source.value };
    case 'lead-time':
      return { kind: source.kind, value: source.value };
    case 'required-items':
      return { kind: source.kind, value: source.value };
    case 'text':
      return { kind: source.kind, value: source.value };
  }
}

export function receiptFor(
  publisher: { key: string; name: string },
  notice: NoticeState,
  keyFingerprint: string,
  savedAt: string,
): Receipt {
  return {
    ...contentOf(notice),
    id: `${publisher.key}/${notice.noticeId}@${notice.version}`,
    publisherKey: publisher.key,
    publisherName: publisher.name,
    noticeId: notice.noticeId,
    version: notice.version,
    title: notice.title,
    statement: notice.statement,
    entryHash: notice.entryHash,
    keyFingerprint,
    savedAt,
  };
}

/** A followed site is named by its real address first, so a chosen name cannot hide it. */
export function followedName(base: string, claimed: string): string {
  return `${new URL(base).host} (calls itself "${claimed.replace(/\s+/g, ' ').trim().slice(0, 40)}")`;
}
