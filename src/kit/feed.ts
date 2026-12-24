import { canonicalize } from './canonical.ts';
import {
  keyFingerprint,
  publicPart,
  samePublicKey,
  sha256,
  signText,
  verifyText,
  type PrivateKeyJwk,
  type PublicKeyJwk,
} from './crypto.ts';
import { fail, ok, type Result } from './result.ts';
import type { Entry, EntryBody, Feed, FeedBody, NoticeContent, Publisher, Severity } from './types.ts';
import { feedProblems, LIMITS } from './validate.ts';

export const ZERO_HASH = `sha256-${'A'.repeat(43)}`;

/** What a reader remembers about a publisher, to notice when its history changes under them. */
export interface Pin {
  publisherId: string;
  key: PublicKeyJwk;
  sequence: number;
  headHash: string;
}

export type NoticeState = NoticeContent & {
  noticeId: string;
  version: number;
  retracted: boolean;
  title: string;
  statement: string;
  issuedAt: string;
  entryHash: string;
  change?: { reason: string; severity: Severity };
};

export interface VerifiedFeed {
  publisher: Publisher;
  keyFingerprint: string;
  issuedAt: string;
  validUntil: string;
  /** True when the publisher has not refreshed the feed within its own promised period. */
  stale: boolean;
  notices: NoticeState[];
  entries: Entry[];
  pin: Pin;
}

export type VerifyCode =
  | 'bad-shape'
  | 'bad-signature'
  | 'broken-chain'
  | 'bad-history'
  | 'publisher-changed'
  | 'untrusted-key'
  | 'rollback'
  | 'history-rewritten';

// Each signed or hashed text starts with its own label, so one can never pass for another.
export function feedSigningInput(body: FeedBody): string {
  return `errata-feed/1\n${canonicalize(body)}`;
}

function entryHashInput(entry: object): string {
  return `errata-entry/1\n${canonicalize(entry)}`;
}

function rotationInput(publisherId: string, sequence: number, newKey: PublicKeyJwk): string {
  return `errata-rotate/1\n${canonicalize({ publisherId, sequence, newKey: publicPart(newKey) })}`;
}

/** Turn the log into the current state of every notice, rejecting impossible histories. */
export function replay(entries: readonly Entry[]): Result<NoticeState[], 'bad-history'> {
  const notices = new Map<string, NoticeState>();
  for (const entry of entries) {
    if (entry.type === 'rotate-key') continue;
    const existing = notices.get(entry.noticeId);
    if (entry.type === 'publish') {
      if (existing) return fail('bad-history', `entry ${entry.sequence} publishes "${entry.noticeId}" twice`);
    } else {
      if (!existing)
        return fail('bad-history', `entry ${entry.sequence} changes unknown notice "${entry.noticeId}"`);
      if (existing.retracted)
        return fail('bad-history', `entry ${entry.sequence} changes a withdrawn notice`);
    }
    if (entry.type === 'retract') {
      // `existing` is set: the guard above returned otherwise.
      notices.set(entry.noticeId, {
        ...(existing as NoticeState),
        version: (existing as NoticeState).version + 1,
        retracted: true,
        issuedAt: entry.issuedAt,
        entryHash: entry.hash,
        change: { reason: entry.reason, severity: entry.severity },
      });
      continue;
    }
    if (existing && existing.kind !== entry.kind) {
      return fail('bad-history', `entry ${entry.sequence} changes the kind of "${entry.noticeId}"`);
    }
    notices.set(entry.noticeId, {
      noticeId: entry.noticeId,
      version: (existing?.version ?? 0) + 1,
      retracted: false,
      title: entry.title,
      statement: entry.statement,
      issuedAt: entry.issuedAt,
      entryHash: entry.hash,
      ...(entry.type === 'correct' ? { change: { reason: entry.reason, severity: entry.severity } } : {}),
      // kind and value were validated together, so the pair is a real NoticeContent.
      ...({ kind: entry.kind, value: entry.value } as NoticeContent),
    });
  }
  return ok([...notices.values()]);
}

async function checkChain(entries: readonly Entry[]): Promise<string | null> {
  let previousHash = ZERO_HASH;
  for (const [index, entry] of entries.entries()) {
    const { hash, ...rest } = entry;
    if (entry.sequence !== index + 1) return `entry ${index + 1} is out of order`;
    if (entry.previousHash !== previousHash) return `entry ${index + 1} does not follow the entry before it`;
    if ((await sha256(entryHashInput(rest))) !== hash) return `entry ${index + 1} was altered`;
    previousHash = hash;
  }
  return null;
}

/**
 * A new key is accepted only if the key the reader already trusts signed it over. A first
 * time reader has no earlier key, so it can only check the links after the first rotation.
 */
async function checkKeys(feed: Feed, pin: Pin | undefined): Promise<string | null> {
  let current: PublicKeyJwk | undefined = pin?.key;
  for (const entry of feed.entries) {
    if (entry.type !== 'rotate-key' || (pin && entry.sequence <= pin.sequence)) continue;
    const input = rotationInput(feed.publisher.id, entry.sequence, entry.newKey);
    if (current && !(await verifyText(current, entry.endorsement, input))) {
      return `the key change at entry ${entry.sequence} was not approved by the previous key`;
    }
    current = entry.newKey;
  }
  if (current && !samePublicKey(current, feed.key)) return 'the signing key changed without approval';
  return null;
}

/**
 * The only way to trust a feed. Pass the pin saved from the last successful read so that
 * forgery, rollback and rewritten history are all refused.
 */
export async function verifyFeed(
  input: unknown,
  options: { pin?: Pin | undefined; now?: Date | undefined } = {},
): Promise<Result<VerifiedFeed, VerifyCode>> {
  const problems = feedProblems(input);
  if (problems.length > 0)
    return fail('bad-shape', `This is not a valid errata feed: ${problems.slice(0, 3).join('; ')}.`);
  const feed = input as Feed;
  const { signature, ...body } = feed;
  if (!(await verifyText(feed.key, signature, feedSigningInput(body)))) {
    return fail('bad-signature', 'The signature does not match. The file was altered or forged.');
  }
  const chainProblem = await checkChain(feed.entries);
  if (chainProblem) return fail('broken-chain', `The history is damaged: ${chainProblem}.`);

  const { pin } = options;
  if (pin) {
    if (pin.publisherId !== feed.publisher.id) {
      return fail('publisher-changed', 'This address now serves a different publisher.');
    }
    if (feed.entries.length < pin.sequence) {
      return fail('rollback', 'The publisher is serving an older history than the one you already saw.');
    }
    const atPin = pin.sequence === 0 ? ZERO_HASH : feed.entries[pin.sequence - 1]?.hash;
    if (atPin !== pin.headHash)
      return fail('history-rewritten', 'Past entries were rewritten since you last looked.');
  }
  const keyProblem = await checkKeys(feed, pin);
  if (keyProblem) return fail('untrusted-key', `The key is not trusted: ${keyProblem}.`);

  const notices = replay(feed.entries);
  if (!notices.success) return fail('bad-history', `The history is not consistent: ${notices.error}.`);

  const head = feed.entries.at(-1);
  return ok({
    publisher: feed.publisher,
    keyFingerprint: await keyFingerprint(feed.key),
    issuedAt: feed.issuedAt,
    validUntil: feed.validUntil,
    stale: (options.now ?? new Date()).getTime() > Date.parse(feed.validUntil),
    notices: notices.data,
    entries: feed.entries,
    pin: {
      publisherId: feed.publisher.id,
      key: publicPart(feed.key),
      sequence: feed.entries.length,
      headHash: head?.hash ?? ZERO_HASH,
    },
  });
}

async function signFeed(body: FeedBody, privateKey: PrivateKeyJwk): Promise<Feed> {
  return { ...body, signature: await signText(privateKey, feedSigningInput(body)) };
}

export interface FeedTimes {
  issuedAt: string;
  validUntil: string;
}

export function createFeed(publisher: Publisher, privateKey: PrivateKeyJwk, times: FeedTimes): Promise<Feed> {
  return signFeed({ errata: '1', publisher, key: publicPart(privateKey), ...times, entries: [] }, privateKey);
}

async function chainEntry(feed: Feed, body: EntryBody, issuedAt: string): Promise<Entry> {
  const unhashed = {
    ...body,
    sequence: feed.entries.length + 1,
    issuedAt,
    previousHash: feed.entries.at(-1)?.hash ?? ZERO_HASH,
  };
  return { ...unhashed, hash: await sha256(entryHashInput(unhashed)) };
}

async function extend(feed: Feed, entry: Entry, key: PublicKeyJwk, signer: PrivateKeyJwk, times: FeedTimes) {
  const next = await signFeed(
    { errata: '1', publisher: feed.publisher, key, ...times, entries: [...feed.entries, entry] },
    signer,
  );
  // Never publish something a reader would refuse.
  const bytes = new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`).length;
  if (bytes > LIMITS.feedBytes) return fail('bad-shape', 'The feed would be larger than readers accept.');
  const checked = await verifyFeed(next, { now: new Date(times.issuedAt) });
  return checked.success ? ok(next) : fail(checked.code, checked.error);
}

/** Sign the same history again with new dates, so that readers know it is still current. */
export async function refreshFeed(
  feed: Feed,
  privateKey: PrivateKeyJwk,
  times: FeedTimes,
): Promise<Result<Feed, VerifyCode>> {
  if (!samePublicKey(feed.key, privateKey))
    return fail('untrusted-key', 'This private key does not match the feed.');
  const { publisher, key, entries } = feed;
  const next = await signFeed({ errata: '1', publisher, key, ...times, entries }, privateKey);
  const checked = await verifyFeed(next, { now: new Date(times.issuedAt) });
  return checked.success ? ok(next) : fail(checked.code, checked.error);
}

/** Publish, correct or withdraw a notice. Returns a new signed feed; the input is unchanged. */
export async function appendEntry(
  feed: Feed,
  body: Exclude<EntryBody, { type: 'rotate-key' }>,
  privateKey: PrivateKeyJwk,
  times: FeedTimes,
): Promise<Result<Feed, VerifyCode>> {
  if (!samePublicKey(feed.key, privateKey))
    return fail('untrusted-key', 'This private key does not match the feed.');
  return extend(feed, await chainEntry(feed, body, times.issuedAt), feed.key, privateKey, times);
}

/** Move to a new signing key. The old key signs the new one, so readers can follow. */
export async function rotateKey(
  feed: Feed,
  oldKey: PrivateKeyJwk,
  newKey: PrivateKeyJwk,
  times: FeedTimes,
): Promise<Result<Feed, VerifyCode>> {
  if (!samePublicKey(feed.key, oldKey)) return fail('untrusted-key', 'The old key does not match the feed.');
  const sequence = feed.entries.length + 1;
  const endorsement = await signText(oldKey, rotationInput(feed.publisher.id, sequence, newKey));
  const entry = await chainEntry(
    feed,
    { type: 'rotate-key', newKey: publicPart(newKey), endorsement },
    times.issuedAt,
  );
  return extend(feed, entry, publicPart(newKey), newKey, times);
}
