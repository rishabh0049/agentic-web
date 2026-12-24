import type { PublicKeyJwk } from './crypto.ts';

export type NoticeKind = 'deadline' | 'lead-time' | 'required-items' | 'text';
export type Severity = 'info' | 'important' | 'urgent';

/** The machine-readable part of a notice. Impact rules read this, never the prose. */
export type NoticeContent =
  | { kind: 'deadline'; value: { date: string } }
  | { kind: 'lead-time'; value: { days: number } }
  | { kind: 'required-items'; value: { items: string[] } }
  | { kind: 'text'; value: Record<string, never> };

export type NoticeDraft = NoticeContent & { noticeId: string; title: string; statement: string };

export type EntryBody =
  | (NoticeDraft & { type: 'publish' })
  | (NoticeDraft & { type: 'correct'; reason: string; severity: Severity })
  | { type: 'retract'; noticeId: string; reason: string; severity: Severity }
  | { type: 'rotate-key'; newKey: PublicKeyJwk; endorsement: string };

export type Entry = EntryBody & { sequence: number; issuedAt: string; previousHash: string; hash: string };

export interface Publisher {
  id: string;
  name: string;
}

export interface FeedBody {
  errata: '1';
  publisher: Publisher;
  key: PublicKeyJwk;
  issuedAt: string;
  validUntil: string;
  entries: Entry[];
}

/** The one file a publisher hosts. */
export interface Feed extends FeedBody {
  signature: string;
}
