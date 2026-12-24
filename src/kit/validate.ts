import { isPlainObject } from './canonical.ts';
import { isIsoDate, isIsoDateTime } from './dates.ts';
import { isSafeText } from './text.ts';

export const LIMITS = {
  feedBytes: 256 * 1024,
  entries: 500,
  name: 120,
  title: 120,
  statement: 500,
  reason: 500,
  items: 30,
  item: 80,
  leadDays: 3650,
} as const;

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const HASH = /^sha256-[A-Za-z0-9_-]{43}$/;
const BASE64URL = /^[A-Za-z0-9_-]{1,200}$/;

export function isNoticeId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

/**
 * Keys must match exactly. A signature only covers the fields we know, so an extra field
 * would be unsigned data travelling inside a signed file.
 */
function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isPublicKey(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    hasExactKeys(value, ['kty', 'crv', 'x', 'y']) &&
    value.kty === 'EC' &&
    value.crv === 'P-256' &&
    typeof value.x === 'string' &&
    BASE64URL.test(value.x) &&
    typeof value.y === 'string' &&
    BASE64URL.test(value.y)
  );
}

export function isNoticeValue(kind: unknown, value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  switch (kind) {
    case 'deadline':
      return hasExactKeys(value, ['date']) && isIsoDate(value.date);
    case 'lead-time':
      return (
        hasExactKeys(value, ['days']) &&
        Number.isInteger(value.days) &&
        (value.days as number) >= 0 &&
        (value.days as number) <= LIMITS.leadDays
      );
    case 'required-items':
      return (
        hasExactKeys(value, ['items']) &&
        Array.isArray(value.items) &&
        value.items.length > 0 &&
        value.items.length <= LIMITS.items &&
        value.items.every((item) => isSafeText(item, LIMITS.item))
      );
    case 'text':
      return hasExactKeys(value, []);
    default:
      return false;
  }
}

function entryProblem(entry: unknown): string | null {
  if (!isPlainObject(entry)) return 'is not an object';
  const base = ['type', 'sequence', 'issuedAt', 'previousHash', 'hash'];
  const notice = ['noticeId', 'title', 'statement', 'kind', 'value'];
  const change = ['reason', 'severity'];
  const shapes: Record<string, string[]> = {
    publish: [...base, ...notice],
    correct: [...base, ...notice, ...change],
    retract: [...base, 'noticeId', ...change],
    'rotate-key': [...base, 'newKey', 'endorsement'],
  };
  const keys =
    typeof entry.type === 'string' && Object.hasOwn(shapes, entry.type) ? shapes[entry.type] : undefined;
  if (!keys) return 'has an unknown type';
  if (!hasExactKeys(entry, keys)) return 'has missing or unexpected fields';
  if (!Number.isInteger(entry.sequence) || (entry.sequence as number) < 1) return 'has a bad sequence';
  if (!isIsoDateTime(entry.issuedAt)) return 'has a bad issuedAt';
  if (typeof entry.previousHash !== 'string' || !HASH.test(entry.previousHash))
    return 'has a bad previousHash';
  if (typeof entry.hash !== 'string' || !HASH.test(entry.hash)) return 'has a bad hash';
  if (entry.type === 'rotate-key') {
    if (!isPublicKey(entry.newKey)) return 'has a bad newKey';
    return typeof entry.endorsement === 'string' && BASE64URL.test(entry.endorsement)
      ? null
      : 'has a bad endorsement';
  }
  if (!isNoticeId(entry.noticeId)) return 'has a bad noticeId';
  if (entry.type !== 'retract') {
    if (!isSafeText(entry.title, LIMITS.title)) return 'has a bad title';
    if (!isSafeText(entry.statement, LIMITS.statement)) return 'has a bad statement';
    if (!isNoticeValue(entry.kind, entry.value)) return 'has a value that does not match its kind';
  }
  if (entry.type !== 'publish') {
    if (!isSafeText(entry.reason, LIMITS.reason)) return 'has a bad reason';
    if (!['info', 'important', 'urgent'].includes(entry.severity as string)) return 'has a bad severity';
  }
  return null;
}

/** Lists everything wrong with the shape of a feed. An empty list means the shape is valid. */
export function feedProblems(input: unknown): string[] {
  if (!isPlainObject(input)) return ['the feed is not a JSON object'];
  if (
    !hasExactKeys(input, ['errata', 'publisher', 'key', 'issuedAt', 'validUntil', 'entries', 'signature'])
  ) {
    return ['the feed has missing or unexpected fields'];
  }
  const problems: string[] = [];
  if (input.errata !== '1') problems.push('unsupported errata version');
  const publisher = input.publisher;
  if (
    !isPlainObject(publisher) ||
    !hasExactKeys(publisher, ['id', 'name']) ||
    !isNoticeId(publisher.id) ||
    !isSafeText(publisher.name, LIMITS.name)
  ) {
    problems.push('bad publisher');
  }
  if (!isPublicKey(input.key)) problems.push('bad key');
  if (!isIsoDateTime(input.issuedAt)) problems.push('bad issuedAt');
  if (!isIsoDateTime(input.validUntil)) problems.push('bad validUntil');
  if (typeof input.signature !== 'string' || !BASE64URL.test(input.signature))
    problems.push('bad signature field');
  if (!Array.isArray(input.entries) || input.entries.length > LIMITS.entries) {
    problems.push('entries must be a list within the size limit');
  } else {
    input.entries.forEach((entry: unknown, index) => {
      const problem = entryProblem(entry);
      if (problem) problems.push(`entry ${index + 1} ${problem}`);
    });
  }
  return problems;
}
