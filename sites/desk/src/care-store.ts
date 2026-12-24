import { isPlainObject } from '../../../src/kit/canonical.ts';
import { isIsoDate, isIsoDateTime } from '../../../src/kit/dates.ts';
import type { NoticeState, Pin } from '../../../src/kit/feed.ts';
import type { Impact, PlanCheck } from '../../../src/kit/impact.ts';
import type { NoticeContent } from '../../../src/kit/types.ts';
import { isNoticeValue } from '../../../src/kit/validate.ts';
import type { Phase } from '../../../src/shared/demo-calendar.ts';
import { errorText, logError } from '../../../src/shared/logger.ts';
import { parseSiteBase } from '../../../src/shared/safe-fetch.ts';

/** `week-later` is the demo's time jump: the demo publishers' feeds after their corrections. */
export type { Phase };

/** A copy of what a publisher signed, kept at the moment the visitor relied on it. */
export type Receipt = NoticeContent & {
  id: string;
  publisherKey: string;
  publisherName: string;
  noticeId: string;
  version: number;
  title: string;
  statement: string;
  entryHash: string;
  keyFingerprint: string;
  savedAt: string;
};

export interface Step {
  id: string;
  title: string;
  receiptId: string;
  check: PlanCheck;
  createdAt: string;
}

export interface CheckReport {
  checkedAt: string;
  results: Record<string, Impact>;
  /** Publishers that could not be verified. Their steps are never reported as fine. */
  problems: { publisherName: string; message: string }[];
  stale: string[];
  /** Organisations an automatic check did not read, so their results are older. */
  unread?: string[];
  /** Notices published after the visitor first saved something from that organisation. */
  news?: { id: string; publisherName: string; title: string; statement: string }[];
}

export interface FollowedSite {
  key: string;
  name: string;
  base: string;
}

export interface CareRecord {
  schema: 1;
  personName: string;
  phase: Phase;
  followed: FollowedSite[];
  pins: Record<string, Pin>;
  receipts: Receipt[];
  steps: Step[];
  /** Newer versions seen for saved notices, by receipt id. A failed read never erases one. */
  corrections: Record<string, NoticeState>;
  lastCheck: CheckReport | null;
  /** Origins the visitor chose to have checked whenever the page is opened. */
  watch: string[];
  /** New notices the visitor has already dismissed. */
  seen: string[];
}

export function emptyRecord(): CareRecord {
  return {
    schema: 1,
    personName: '',
    phase: 'now',
    followed: [],
    pins: {},
    receipts: [],
    steps: [],
    corrections: {},
    lastCheck: null,
    watch: [],
    seen: [],
  };
}

const isText = (value: unknown): value is string => typeof value === 'string';

function isPin(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isText(value.publisherId) &&
    isText(value.headHash) &&
    Number.isInteger(value.sequence) &&
    isPlainObject(value.key) &&
    isText(value.key.x) &&
    isText(value.key.y)
  );
}

function isReceipt(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    [value.id, value.publisherKey, value.publisherName, value.noticeId, value.title, value.statement].every(
      isText,
    ) &&
    isText(value.entryHash) &&
    isText(value.keyFingerprint) &&
    Number.isInteger(value.version) &&
    isIsoDateTime(value.savedAt) &&
    isNoticeValue(value.kind, value.value)
  );
}

function isCheck(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  switch (value.kind) {
    case 'deadline':
      return isIsoDate(value.actOn);
    case 'lead-time':
      return isIsoDate(value.bookOn) && isIsoDate(value.eventOn);
    case 'required-items':
      return Array.isArray(value.have) && value.have.every(isText);
    case 'text':
      return true;
    default:
      return false;
  }
}

function isStep(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    [value.id, value.title, value.receiptId, value.createdAt].every(isText) &&
    isCheck(value.check)
  );
}

function isCorrection(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    Number.isInteger(value.version) &&
    isText(value.statement) &&
    typeof value.retracted === 'boolean' &&
    isNoticeValue(value.kind, value.value)
  );
}

function isReport(value: unknown): boolean {
  return (
    value === null ||
    (isPlainObject(value) &&
      isText(value.checkedAt) &&
      isPlainObject(value.results) &&
      Object.values(value.results).every(
        (r) => isPlainObject(r) && isText(r.status) && isText(r.headline) && isText(r.detail),
      ) &&
      Array.isArray(value.problems) &&
      value.problems.every((x) => isPlainObject(x) && isText(x.publisherName) && isText(x.message)) &&
      Array.isArray(value.stale) &&
      value.stale.every(isText) &&
      (value.unread === undefined || (Array.isArray(value.unread) && value.unread.every(isText))) &&
      (value.news === undefined ||
        (Array.isArray(value.news) &&
          value.news.every(
            (x) => isPlainObject(x) && [x.id, x.publisherName, x.title, x.statement].every(isText),
          ))))
  );
}

function isFollowed(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    isText(value.key) &&
    isText(value.name) &&
    isText(value.base) &&
    parseSiteBase(value.base).success
  );
}

/** Browser storage is user-editable and may be from an old version, so it is checked on read. */
export function isCareRecord(value: unknown): value is CareRecord {
  return (
    isPlainObject(value) &&
    value.schema === 1 &&
    isText(value.personName) &&
    (value.phase === 'now' || value.phase === 'week-later') &&
    Array.isArray(value.followed) &&
    value.followed.every(isFollowed) &&
    isPlainObject(value.pins) &&
    Object.values(value.pins).every(isPin) &&
    Array.isArray(value.receipts) &&
    value.receipts.every(isReceipt) &&
    Array.isArray(value.steps) &&
    value.steps.every(isStep) &&
    isPlainObject(value.corrections) &&
    Object.values(value.corrections).every(isCorrection) &&
    isReport(value.lastCheck) &&
    [value.watch, value.seen].every((x) => x === undefined || (Array.isArray(x) && x.every(isText)))
  );
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  /** Set when nothing written here will outlive the page. */
  volatile?: boolean;
};

export function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** localStorage, or memory when the browser blocks storage (some private modes do). */
export function browserStorage(): StorageLike {
  try {
    // Only reading is tried here: a full storage still holds the record and must be read.
    localStorage.getItem('errata.probe');
    return localStorage;
  } catch {
    return { ...memoryStorage(), volatile: true };
  }
}

export const STORAGE_KEY = 'errata.care.v1';

export class RecordStore {
  private readonly storage: StorageLike;

  constructor(storage: StorageLike) {
    this.storage = storage;
  }

  /** Whether a write made now would still be there next time. */
  persists(): boolean {
    if (this.storage.volatile) return false;
    if (!this.write('errata.probe', '1')) return false;
    this.storage.removeItem('errata.probe');
    return true;
  }

  /** `recovered` is true when saved data was unreadable. It is kept aside, not overwritten. */
  load(): { record: CareRecord; recovered: boolean } {
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
      if (raw === null) return { record: emptyRecord(), recovered: false };
      const parsed = JSON.parse(raw) as unknown;
      // Records saved by an earlier version lack the newer fields.
      if (isCareRecord(parsed)) return { record: { ...emptyRecord(), ...parsed }, recovered: false };
    } catch (error) {
      logError('RecordStore.load', 'saved record is unreadable', { error: errorText(error) });
    }
    if (raw !== null) this.write(`${STORAGE_KEY}.unreadable`, raw);
    return { record: emptyRecord(), recovered: true };
  }

  /** Deleting the record must also delete the unreadable copy that was set aside. */
  clearAside(): void {
    try {
      this.storage.removeItem(`${STORAGE_KEY}.unreadable`);
    } catch (error) {
      logError('RecordStore.clearAside', 'could not remove the old copy', { error: errorText(error) });
    }
  }

  /** False when the browser refused to store, for example because storage is full. */
  save(record: CareRecord): boolean {
    return this.write(STORAGE_KEY, JSON.stringify(record)) && !this.storage.volatile;
  }

  private write(key: string, value: string): boolean {
    try {
      this.storage.setItem(key, value);
      return true;
    } catch (error) {
      logError('RecordStore.write', 'browser storage refused the write', { error: errorText(error) });
      return false;
    }
  }
}
