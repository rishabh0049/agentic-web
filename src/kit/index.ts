/** errata-kit: publish and verify correctable notices. No dependencies. */
export { buildCalendar, feedCalendar, type CalendarEvent } from './calendar.ts';
export { canonicalize } from './canonical.ts';
export { correctionsOf, type Correction } from './corrections.ts';
export { generateKeyPair, keyFingerprint, type PrivateKeyJwk, type PublicKeyJwk } from './crypto.ts';
export { daysBetween, formatDate, isIsoDate, plural } from './dates.ts';
export {
  appendEntry,
  createFeed,
  replay,
  rotateKey,
  verifyFeed,
  type FeedTimes,
  type NoticeState,
  type Pin,
  type VerifiedFeed,
  type VerifyCode,
} from './feed.ts';
export { assessImpact, type Impact, type ImpactStatus, type PlanCheck } from './impact.ts';
export { fail, ok, type Result } from './result.ts';
export { isSafeText } from './text.ts';
export type {
  Entry,
  EntryBody,
  Feed,
  NoticeContent,
  NoticeDraft,
  NoticeKind,
  Publisher,
  Severity,
} from './types.ts';
export { feedProblems, isNoticeId, LIMITS } from './validate.ts';
