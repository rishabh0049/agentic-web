/** The Care Desk's one service. Buttons and agent actions both go through it. */
import { samePublicKey } from '../../../src/kit/crypto.ts';
import { daysBetween, formatDate, isIsoDate, localDate, plural, shiftDays } from '../../../src/kit/dates.ts';
import {
  verifyFeed,
  type NoticeState,
  type Pin,
  type VerifiedFeed,
  type VerifyCode,
} from '../../../src/kit/feed.ts';
import { assessImpact, type Impact, type PlanCheck } from '../../../src/kit/impact.ts';
import { fail, ok, type Result } from '../../../src/kit/result.ts';
import { isSafeText } from '../../../src/kit/text.ts';
import { LIMITS } from '../../../src/kit/validate.ts';
import type { ConsentGate, ContactTarget } from '../../../src/shared/consent.ts';
import { demoClock, demoDay } from '../../../src/shared/demo-calendar.ts';
import { logError } from '../../../src/shared/logger.ts';
import { parseSiteBase, type FetchCode, type JsonFetcher } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import {
  emptyRecord,
  type CareRecord,
  type CheckReport,
  type Phase,
  type Receipt,
  type RecordStore,
  type Step,
} from './care-store.ts';
import { followedName, receiptFor } from './receipt.ts';
import { parseSavedRecord, rebuildReceipt, rebuildSteps, savedSites } from './restore.ts';

export type DeskCode =
  | FetchCode
  | VerifyCode
  | 'declined'
  | 'unknown-publisher'
  | 'unknown-notice'
  | 'unknown-step'
  | 'invalid'
  | 'nothing-saved'
  | 'superseded'
  | 'bad-url';

export type DeskResult<T> = Result<T, DeskCode>;

export interface PublisherRef extends ContactTarget {
  key: string;
  base: string;
  builtIn: boolean;
}

export interface StepInput {
  title: string;
  publisherKey: string;
  noticeId: string;
  /** For a deadline: when you will act. For a lead time: when you will book. */
  actOn?: string | undefined;
  eventOn?: string | undefined;
  have?: string[] | undefined;
}

/** What is needed to put a removed step back. */
export interface RemovedStep {
  step: Step;
  index: number;
  lastCheck: CheckReport | null;
  generation: number;
}

export interface Restored {
  steps: number;
  /** Saved notices that could not be confirmed, and why. */
  skipped: number;
  problems: string[];
}

export interface CareDeskDeps {
  config: SiteConfig;
  store: RecordStore;
  consent: ConsentGate;
  fetchJson: JsonFetcher;
  now?: () => Date;
  newId?: () => string;
}

const MAX_STEPS = 100;
const MAX_FOLLOWED = 20;
const MAX_SEEN = 500;

export const DEMO_STEPS: StepInput[] = [
  {
    title: 'Send the home support application',
    publisherKey: 'benefits',
    noticeId: 'application-deadline',
    actOn: '2027-03-19',
  },
  {
    title: 'Book the ride to the clinic',
    publisherKey: 'transit',
    noticeId: 'ride-booking-notice',
    actOn: '2027-03-08',
    eventOn: '2027-03-12',
  },
  {
    title: 'Pack for the first clinic visit',
    publisherKey: 'clinic',
    noticeId: 'visit-documents',
    have: ['Photo ID', 'Insurance card', 'Medication list'],
  },
];

const changedAgain = () =>
  fail('invalid', 'That notice has changed since you last saw it. Read the new text, then try again.');

/** Whether everything in one record is still in the other, in the same demo week. */
const keeps = (before: CareRecord, after: CareRecord) => {
  const ids = (r: CareRecord) =>
    [r.steps.map((s) => s.id), r.receipts.map((x) => x.id), r.followed.map((f) => f.key)].flat();
  const present = new Set(ids(after));
  return before.phase === after.phase && ids(before).every((id) => present.has(id));
};

const isBlank = (record: CareRecord) =>
  record.receipts.length === 0 &&
  record.followed.length === 0 &&
  record.personName === '' &&
  Object.keys(record.pins).length === 0;

/** Turn what the visitor entered into a rule that fits the notice, or say what is missing. */
export function buildCheck(
  notice: NoticeState | Receipt,
  input: StepInput,
  today = '',
): DeskResult<PlanCheck> {
  const past = () => fail<'invalid'>('invalid', 'That date has already passed. Choose today or later.');
  switch (notice.kind) {
    case 'deadline': {
      if (!isIsoDate(input.actOn)) return fail('invalid', 'Enter the date you plan to act, as a real date.');
      if (input.actOn < today) return past();
      const due = notice.value.date;
      if (due && due < today)
        return fail('invalid', 'That deadline has passed, so there is nothing left to plan.');
      return due && input.actOn > due
        ? fail('invalid', `The deadline is ${formatDate(due)}. Choose that day or earlier.`)
        : ok({ kind: 'deadline', actOn: input.actOn });
    }
    case 'lead-time': {
      if (!isIsoDate(input.actOn) || !isIsoDate(input.eventOn)) {
        return fail('invalid', 'Enter both the date you will book and the date you need it.');
      }
      if (input.actOn < today) return past();
      if (input.actOn > input.eventOn)
        return fail('invalid', 'The booking date cannot be after the date you need it.');
      const days = notice.value.days;
      if (daysBetween(input.actOn, input.eventOn) >= days)
        return ok({ kind: 'lead-time', bookOn: input.actOn, eventOn: input.eventOn });
      const latest = shiftDays(input.eventOn, -days);
      return fail(
        'invalid',
        latest < today
          ? `This needs ${plural(days, 'day')} of notice, so it is too late for that date. Choose a later one.`
          : `This needs ${plural(days, 'day')} of notice. Book by ${formatDate(latest)}.`,
      );
    }
    case 'required-items': {
      const have = input.have ?? [];
      return have.length <= LIMITS.items && have.every((item) => isSafeText(item, LIMITS.item))
        ? ok({ kind: 'required-items', have })
        : fail('invalid', 'The list of items is not valid.');
    }
    case 'text':
      return ok({ kind: 'text' });
  }
}

export class CareDesk {
  private record: CareRecord;
  private readonly listeners = new Set<() => void>();
  private readonly eraseListeners = new Set<() => void>();
  private readonly feeds = new Map<string, VerifiedFeed>();
  /**
   * Raised whenever the record is replaced. Each operation notes it before its first
   * await, so that work started earlier cannot write into the new record.
   */
  private generation = 0;
  private readonly config: SiteConfig;
  private readonly store: RecordStore;
  private readonly consent: ConsentGate;
  private readonly fetchJson: JsonFetcher;
  private readonly now: () => Date;
  private readonly newId: () => string;
  /** True when saved data could not be read at start. */
  readonly recovered: boolean;
  storageFailed = false;

  constructor(deps: CareDeskDeps) {
    this.config = deps.config;
    this.store = deps.store;
    this.consent = deps.consent;
    this.fetchJson = deps.fetchJson;
    this.now = deps.now ?? (() => new Date());
    this.newId = deps.newId ?? (() => crypto.randomUUID());
    const loaded = this.store.load();
    this.record = loaded.record;
    this.recovered = loaded.recovered;
    this.storageFailed = !this.store.persists();
  }

  getState = (): CareRecord => this.record;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Other holders of the visitor's choices, such as the runtime, forget them too. */
  onErase(listener: () => void): () => void {
    this.eraseListeners.add(listener);
    return () => this.eraseListeners.delete(listener);
  }

  /** Another tab changed the saved record. */
  reload(): void {
    const next = this.store.load().record;
    const erased = !isBlank(this.record) && isBlank(next);
    // Only a replaced record stops work in progress. Another tab's routine check must not.
    if (erased || !keeps(this.record, next)) this.generation += 1;
    this.record = next;
    this.feeds.clear();
    // Deleting in one tab withdraws the permissions given in this one.
    if (erased) this.forgetChoices();
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private update(change: (record: CareRecord) => Partial<CareRecord>): void {
    this.record = { ...this.record, ...change(this.record) };
    this.storageFailed = !this.store.save(this.record);
    this.emit();
  }

  publishers(): PublisherRef[] {
    const builtIn = this.config.publishers.map((p) => ({
      key: p.key,
      name: p.name,
      base: p.base,
      origin: new URL(p.base).origin,
      builtIn: true,
    }));
    const followed = this.record.followed.map((f) => ({
      ...f,
      origin: new URL(f.base).origin,
      builtIn: false,
    }));
    return [...builtIn, ...followed];
  }

  publisher(key: string): PublisherRef | undefined {
    return this.publishers().find((p) => p.key === key);
  }

  /** The last verified copy of a feed, if one was read in this visit. */
  cachedNotice(publisherKey: string, noticeId: string): NoticeState | undefined {
    return this.feeds.get(publisherKey)?.notices.find((n) => n.noticeId === noticeId);
  }

  private async allow(targets: PublisherRef[], purpose: string): Promise<DeskResult<true>> {
    // Every read here is of a public notice file, which is what the visitor chose to allow.
    const unasked = targets.filter((t) => !this.record.watch.includes(t.origin));
    if (unasked.length === 0) return ok(true);
    const names = unasked.map((t) => t.name).join(', ');
    return (await this.consent.approve(unasked, purpose))
      ? ok(true)
      : fail('declined', `You did not allow contacting ${names}.`);
  }

  private superseded<T>(): DeskResult<T> {
    return fail('superseded', 'The record changed while this was running, so nothing was done.');
  }

  private async readFeed(
    publisher: PublisherRef,
    phase: Phase,
    /** Every position already known. The feed must extend each of them. */
    ...pins: (Pin | undefined)[]
  ): Promise<DeskResult<VerifiedFeed>> {
    const file = publisher.builtIn && phase === 'week-later' ? 'errata.week-later.json' : 'errata.json';
    const fetched = await this.fetchJson(`${publisher.base}${file}`);
    if (!fetched.success) return fail(fetched.code, `${publisher.name}: ${fetched.error}`);
    const now = this.calendarFor(publisher.key, phase).now;
    let verified = await verifyFeed(fetched.data, { pin: pins[0], now });
    for (const pin of pins.slice(1)) {
      if (verified.success && pin) verified = await verifyFeed(fetched.data, { pin, now });
    }
    if (!verified.success) {
      logError('CareDesk.readFeed', 'feed refused', { publisher: publisher.key, code: verified.code });
      return fail(verified.code, `${publisher.name}: ${verified.error}`);
    }
    return verified;
  }

  /** Fetch and verify one feed. Callers must have asked for consent first. */
  private async load(
    publisher: PublisherRef,
    phase: Phase,
    generation: number,
    /** Accept a shorter history and remember nothing: the demo starts its history over. */
    fresh = false,
  ): Promise<DeskResult<VerifiedFeed>> {
    if (generation !== this.generation) return this.superseded();
    const known = this.record.pins[publisher.key];
    const verified = await this.readFeed(publisher, phase, fresh ? undefined : known);
    if (!verified.success) return verified;
    if (generation !== this.generation) return this.superseded();
    if (fresh) {
      // The history may start over, but not under another publisher or key.
      const { publisherId, key } = verified.data.pin;
      if (known && (publisherId !== known.publisherId || !samePublicKey(key, known.key)))
        return fail(
          'untrusted-key',
          `${publisher.name}: The signing key is not the one you saw before. Delete your record to start again.`,
        );
      return verified;
    }
    this.feeds.set(publisher.key, verified.data);
    // A slower read of an older copy must not move the pin backwards.
    const pinned = this.record.pins[publisher.key];
    if (!pinned || verified.data.pin.sequence >= pinned.sequence) {
      this.update((r) => ({ pins: { ...r.pins, [publisher.key]: verified.data.pin } }));
    }
    this.absorb(publisher, verified.data);
    return verified;
  }

  /** What day it is for a publisher: the demo calendar for the fictional ones, else the real one. */
  calendarFor(publisherKey: string, phase: Phase = this.record.phase): { now: Date; today: string } {
    const { demoDate, publishers } = this.config;
    if (publishers.some((p) => p.key === publisherKey)) {
      return { now: demoClock(demoDate, phase), today: demoDay(demoDate, phase) };
    }
    const now = this.now();
    return { now, today: localDate(now) };
  }

  /** Judge one step. Only a current, verified feed can say that a step is fine. */
  private judge(step: Step, loaded: DeskResult<VerifiedFeed> | undefined): Impact {
    const receipt = this.record.receipts.find((r) => r.id === step.receiptId);
    const feed = loaded?.success ? loaded.data : undefined;
    const current = feed?.notices.find((n) => n.noticeId === receipt?.noticeId);
    if (receipt && feed && !feed.stale) {
      return assessImpact(receipt.version, step.check, current, this.calendarFor(receipt.publisherKey).today);
    }
    const reason =
      loaded && !loaded.success
        ? loaded.error
        : feed
          ? 'The publisher has not refreshed its notices in the time it promised. Confirm with them directly.'
          : 'The publisher of this notice is not available.';
    // Bad news already known stays on screen, even when it cannot be re-checked.
    const known = current ?? (receipt && this.record.corrections[receipt.id]);
    if (receipt && known) {
      const impact = assessImpact(
        receipt.version,
        step.check,
        known,
        this.calendarFor(receipt.publisherKey).today,
      );
      if (impact.status === 'action-needed' || impact.status === 'withdrawn') {
        return { ...impact, detail: `${impact.detail} ${reason}` };
      }
    }
    return { status: 'unverifiable', headline: 'Cannot check this step', detail: reason };
  }

  /** Every verified read updates what is known, so that no earlier result stays on screen. */
  private absorb(publisher: PublisherRef, feed: VerifiedFeed): void {
    const receipts = this.record.receipts.filter((r) => r.publisherKey === publisher.key);
    const found: Record<string, NoticeState> = {};
    for (const receipt of receipts) {
      const notice = feed.notices.find((n) => n.noticeId === receipt.noticeId);
      const seen = this.record.corrections[receipt.id]?.version ?? receipt.version;
      if (notice && notice.version > seen) found[receipt.id] = notice;
    }
    if (Object.keys(found).length > 0) {
      this.update((r) => ({ corrections: { ...r.corrections, ...found } }));
    }
    const report = this.record.lastCheck;
    const ids = new Set(receipts.map((r) => r.id));
    const affected = this.record.steps.filter(
      (s) => ids.has(s.receiptId) && (report?.results[s.id] ?? this.record.corrections[s.receiptId]),
    );
    if (affected.length === 0) return;
    const results = { ...report?.results };
    for (const step of affected) results[step.id] = this.judge(step, ok(feed));
    this.update(() => ({
      lastCheck: {
        ...report,
        checkedAt: report?.checkedAt ?? this.now().toISOString(),
        results,
        problems: (report?.problems ?? []).filter((p) => p.publisherName !== publisher.name),
        stale: [
          ...(report?.stale ?? []).filter((name) => name !== publisher.name),
          ...(feed.stale ? [publisher.name] : []),
        ],
      },
    }));
  }

  async readNotices(
    publisherKey: string,
  ): Promise<DeskResult<{ publisher: PublisherRef; feed: VerifiedFeed }>> {
    const publisher = this.publisher(publisherKey);
    if (!publisher) return fail('unknown-publisher', 'No such publisher.');
    const generation = this.generation;
    const allowed = await this.allow([publisher], 'read its public notices');
    if (!allowed.success) return allowed;
    const feed = await this.load(publisher, this.record.phase, generation);
    return feed.success ? ok({ publisher, feed: feed.data }) : feed;
  }

  /** The notices already read in this visit. Contacts nobody. */
  alreadyRead(publisherKey: string): { publisher: PublisherRef; feed: VerifiedFeed } | null {
    const publisher = this.publisher(publisherKey);
    const feed = this.feeds.get(publisherKey);
    return publisher && feed ? { publisher, feed } : null;
  }

  private keep(publisher: PublisherRef, notice: NoticeState, fingerprint: string): Receipt {
    // The fictional organisations date receipts by their own calendar, like everything else.
    const savedAt = this.calendarFor(publisher.key).now.toISOString();
    const receipt = receiptFor(publisher, notice, fingerprint, savedAt);
    this.update((r) => ({ receipts: [...r.receipts.filter((x) => x.id !== receipt.id), receipt] }));
    return receipt;
  }

  async saveNotice(publisherKey: string, noticeId: string): Promise<DeskResult<Receipt>> {
    const generation = this.generation;
    const read = await this.readNotices(publisherKey);
    if (!read.success) return read;
    if (generation !== this.generation) return this.superseded();
    const { publisher, feed } = read.data;
    const notice = feed.notices.find((n) => n.noticeId === noticeId);
    if (!notice) return fail('unknown-notice', `${publisher.name} has no notice "${noticeId}".`);
    if (notice.retracted)
      return fail('unknown-notice', 'That notice was withdrawn, so it cannot be relied on.');
    return ok(this.keep(publisher, notice, feed.keyFingerprint));
  }

  /** The newest saved copy of a notice. */
  latestReceipt(publisherKey: string, noticeId: string): Receipt | undefined {
    return this.record.receipts
      .filter((r) => r.publisherKey === publisherKey && r.noticeId === noticeId)
      .sort((a, b) => b.version - a.version)[0];
  }

  addStep(input: StepInput): DeskResult<string> {
    const title = input.title.trim();
    if (!isSafeText(title, LIMITS.title))
      return fail('invalid', `Give the step a title of up to ${LIMITS.title} characters.`);
    if (this.record.steps.length >= MAX_STEPS)
      return fail('invalid', 'The plan is full. Remove a step first.');
    const receipt = this.latestReceipt(input.publisherKey, input.noticeId);
    if (!receipt)
      return fail('unknown-notice', 'Save that notice first, so the step has something to rest on.');
    if (this.record.corrections[receipt.id])
      return fail('invalid', 'That notice changed since you saved it. Save it again first.');
    const check = buildCheck(receipt, input, this.calendarFor(receipt.publisherKey).today);
    if (!check.success) return check;
    const step = {
      id: this.newId(),
      title,
      receiptId: receipt.id,
      check: check.data,
      createdAt: this.now().toISOString(),
    };
    this.update((r) => ({ steps: [...r.steps, step] }));
    return ok(step.id);
  }

  removeStep(stepId: string): RemovedStep | null {
    const index = this.record.steps.findIndex((s) => s.id === stepId);
    const step = this.record.steps[index];
    if (!step) return null;
    const removed = { step, index, lastCheck: this.record.lastCheck, generation: this.generation };
    this.update((r) => {
      const steps = r.steps.filter((s) => s.id !== stepId);
      const results = Object.fromEntries(
        Object.entries(r.lastCheck?.results ?? {}).filter(([id]) => id !== stepId),
      );
      // With no step left there is nothing for a report to be about.
      return { steps, lastCheck: steps.length > 0 && r.lastCheck ? { ...r.lastCheck, results } : null };
    });
    return removed;
  }

  /** Undo a removal. False when the record has since been replaced, so it cannot be done. */
  restoreStep(removed: RemovedStep): boolean {
    const { step, index } = removed;
    const usable =
      removed.generation === this.generation &&
      this.record.steps.length < MAX_STEPS &&
      !this.record.steps.some((s) => s.id === step.id) &&
      this.record.receipts.some((r) => r.id === step.receiptId);
    if (!usable) return false;
    this.update((r) => {
      const steps = [...r.steps];
      steps.splice(index, 0, step);
      const result = removed.lastCheck?.results[step.id];
      const report = r.lastCheck ?? removed.lastCheck;
      return {
        steps,
        lastCheck: report && {
          ...report,
          results: { ...report.results, ...(result ? { [step.id]: result } : {}) },
        },
      };
    });
    return true;
  }

  /** Stop following a site, along with what was saved from it. Its pin is kept. */
  unfollow(key: string): void {
    this.generation += 1;
    this.feeds.delete(key);
    const { name, origin } = this.publisher(key) ?? {};
    const gone = new Set(this.record.receipts.filter((x) => x.publisherKey === key).map((x) => x.id));
    for (const step of this.record.steps.filter((s) => gone.has(s.receiptId))) this.removeStep(step.id);
    this.update((r) => ({
      followed: r.followed.filter((f) => f.key !== key),
      receipts: r.receipts.filter((x) => !gone.has(x.id)),
      corrections: Object.fromEntries(Object.entries(r.corrections).filter(([id]) => !gone.has(id))),
      lastCheck: r.lastCheck && {
        ...r.lastCheck,
        problems: r.lastCheck.problems.filter((p) => p.publisherName !== name),
        stale: r.lastCheck.stale.filter((x) => x !== name),
        unread: (r.lastCheck.unread ?? []).filter((x) => x !== name),
        news: (r.lastCheck.news ?? []).filter((x) => x.publisherName !== name),
      },
    }));
    // A permission goes with the site it was given for.
    if (!this.publishers().some((p) => p.origin === origin)) {
      this.setWatch(this.record.watch.filter((o) => o !== origin));
    }
  }

  /** The visitor's choice of which organisations to read without being asked each time. */
  setWatch(origins: string[]): void {
    // An approval given while an origin was watched was never used, and must not linger.
    for (const origin of this.record.watch) {
      if (!origins.includes(origin)) this.consent.revokeOnce(origin);
    }
    this.update(() => ({ watch: [...new Set(origins)] }));
  }

  /** The organisations the visitor has saved something from. */
  involved(): PublisherRef[] {
    const keys = new Set(this.record.receipts.map((r) => r.publisherKey));
    return this.publishers().filter((p) => keys.has(p.key));
  }

  /** Notices published since the visitor first relied on this organisation. */
  private newsFrom(publisher: PublisherRef, feed: VerifiedFeed): NonNullable<CheckReport['news']> {
    const saved = this.record.receipts.filter((r) => r.publisherKey === publisher.key);
    const since = Math.min(...saved.map((r) => Date.parse(r.savedAt)));
    const known = new Set(saved.map((r) => r.noticeId));
    const added = new Set(
      feed.entries.flatMap((e) =>
        e.type === 'publish' && Date.parse(e.issuedAt) > since && !known.has(e.noticeId) ? [e.noticeId] : [],
      ),
    );
    return feed.notices
      .filter((n) => added.has(n.noticeId) && !n.retracted)
      .map((n) => ({
        id: `${publisher.key}/${n.noticeId}`,
        publisherName: publisher.name,
        title: n.title,
        statement: n.statement,
      }))
      .filter((n) => !this.record.seen.includes(n.id))
      .slice(-5);
  }

  /** The visitor has read about a new notice and does not need telling again. */
  dismissNews(id: string): void {
    this.update((r) => ({
      seen: [...r.seen.filter((x) => x !== id), id].slice(-MAX_SEEN),
      lastCheck: r.lastCheck && {
        ...r.lastCheck,
        news: (r.lastCheck.news ?? []).filter((x) => x.id !== id),
      },
    }));
  }

  /** Judge every step against what was just read. What was not read keeps what was last said. */
  private report(publishers: PublisherRef[], loaded: Map<string, DeskResult<VerifiedFeed>>): CheckReport {
    const previous = this.record.lastCheck;
    const unread = new Set(
      this.involved()
        .filter((p) => !loaded.has(p.key))
        .map((p) => p.name),
    );
    const report = {
      checkedAt: this.now().toISOString(),
      unread: [...unread],
      results: {} as CheckReport['results'],
      problems: (previous?.problems ?? []).filter((x) => unread.has(x.publisherName)),
      stale: (previous?.stale ?? []).filter((name) => unread.has(name)),
      news: (previous?.news ?? []).filter((x) => unread.has(x.publisherName)),
    };
    for (const publisher of publishers) {
      const feed = loaded.get(publisher.key);
      if (feed && !feed.success) report.problems.push({ publisherName: publisher.name, message: feed.error });
      if (feed?.success) {
        if (feed.data.stale) report.stale.push(publisher.name);
        report.news.push(...this.newsFrom(publisher, feed.data));
      }
    }
    for (const step of this.record.steps) {
      const receipt = this.record.receipts.find((r) => r.id === step.receiptId);
      if (receipt && !loaded.has(receipt.publisherKey) && this.publisher(receipt.publisherKey)) {
        const kept = previous?.results[step.id];
        if (kept) report.results[step.id] = kept;
        continue;
      }
      report.results[step.id] = this.judge(step, receipt && loaded.get(receipt.publisherKey));
    }
    return report;
  }

  /** Re-read the publishers the visitor relied on and judge each step again. */
  async checkForCorrections(options: { automatic?: boolean } = {}): Promise<DeskResult<CheckReport>> {
    // An automatic check reads only what the visitor chose to have read without being asked.
    const publishers = this.involved().filter(
      (p) => !options.automatic || this.record.watch.includes(p.origin),
    );
    if (publishers.length === 0)
      return fail('nothing-saved', 'Nothing is saved yet, so there is nothing to check.');
    const generation = this.generation;
    const allowed = await this.allow(publishers, 'check for corrections');
    if (!allowed.success) return allowed;

    const phase = this.record.phase;
    const loaded = new Map(
      await Promise.all(publishers.map(async (p) => [p.key, await this.load(p, phase, generation)] as const)),
    );
    if (generation !== this.generation) return this.superseded();

    const report = this.report(publishers, loaded);
    this.update(() => ({ lastCheck: report }));
    return ok(report);
  }

  /** The newest version of a saved notice that the page has shown. */
  private shownVersion(receipt: Receipt): number {
    return this.record.corrections[receipt.id]?.version ?? receipt.version;
  }

  /** The visitor read the correction and re-planned: rest the step on the current notice. */
  async updateStep(
    stepId: string,
    changes: Omit<StepInput, 'title' | 'publisherKey' | 'noticeId'>,
  ): Promise<DeskResult<true>> {
    const step = this.record.steps.find((s) => s.id === stepId);
    const old = step && this.record.receipts.find((r) => r.id === step.receiptId);
    if (!step || !old) return fail('unknown-step', 'That step no longer exists.');
    const shown = this.shownVersion(old);
    const generation = this.generation;
    const read = await this.readNotices(old.publisherKey);
    if (!read.success) return read;
    if (generation !== this.generation) return this.superseded();
    const { publisher, feed } = read.data;
    const notice = feed.notices.find((n) => n.noticeId === old.noticeId);
    if (!notice || notice.retracted)
      return fail('unknown-notice', 'That notice was withdrawn, so it cannot be relied on.');
    if (notice.version !== shown) return changedAgain();
    // Checked before anything is saved, so that a refused date changes nothing.
    const check = buildCheck(
      notice,
      { title: step.title, publisherKey: old.publisherKey, noticeId: old.noticeId, ...changes },
      this.calendarFor(old.publisherKey).today,
    );
    if (!check.success) return check;
    const receipt = this.keep(publisher, notice, feed.keyFingerprint);
    const updated = { ...step, receiptId: receipt.id, check: check.data };
    const impact = this.judge(updated, ok(feed));
    this.update((r) => ({
      steps: r.steps.map((s) => (s.id === stepId ? updated : s)),
      lastCheck: r.lastCheck && { ...r.lastCheck, results: { ...r.lastCheck.results, [stepId]: impact } },
    }));
    return ok(true);
  }

  /** The visitor read a change that does not break the plan: rest the step on the new text. */
  async acknowledge(stepId: string): Promise<DeskResult<true>> {
    const step = this.record.steps.find((s) => s.id === stepId);
    const old = step && this.record.receipts.find((r) => r.id === step.receiptId);
    if (!step || !old) return fail('unknown-step', 'That step no longer exists.');
    const shown = this.shownVersion(old);
    const generation = this.generation;
    const read = await this.readNotices(old.publisherKey);
    if (!read.success) return read;
    if (generation !== this.generation) return this.superseded();
    const { publisher, feed } = read.data;
    const notice = feed.notices.find((n) => n.noticeId === old.noticeId);
    // Only what was on the screen can be accepted.
    if (notice && notice.version !== shown) return changedAgain();
    const { status } = this.judge(step, ok(feed));
    if (!notice || (status !== 'still-ok' && status !== 'review'))
      return fail('invalid', 'That step needs another look. Check for corrections again.');
    const updated = { ...step, receiptId: this.keep(publisher, notice, feed.keyFingerprint).id };
    const impact = this.judge(updated, ok(feed));
    this.update((r) => ({
      steps: r.steps.map((s) => (s.id === stepId ? updated : s)),
      lastCheck: r.lastCheck && { ...r.lastCheck, results: { ...r.lastCheck.results, [stepId]: impact } },
    }));
    return ok(true);
  }

  /** Bring back a downloaded record, after confirming each saved notice with its publisher. */
  async restore(text: string): Promise<DeskResult<Restored>> {
    const saved = parseSavedRecord(text);
    if (!saved) return fail('invalid', 'That file is not a record saved by Errata.');
    const builtIn = this.publishers().filter((p) => p.builtIn);
    const bases = builtIn.map((p) => p.base);
    if (saved.receipts.length === 0)
      return fail('nothing-saved', 'That file has no saved notices to restore.');
    const wanted = [
      ...builtIn.filter((p) => saved.receipts.some((r) => r.publisherKey === p.key)),
      ...savedSites(saved, bases, MAX_FOLLOWED),
    ];
    const generation = this.generation;
    const allowed = await this.allow(wanted, 'confirm your saved record against their notices');
    if (!allowed.success) return allowed;
    const read = await Promise.all(
      wanted.map(
        async (p) =>
          [p, await this.readFeed(p, saved.phase, this.record.pins[p.key], saved.pins[p.key])] as const,
      ),
    );
    if (generation !== this.generation) return this.superseded();

    const problems: string[] = [];
    const loaded = new Map<string, { publisher: PublisherRef; feed: VerifiedFeed }>();
    for (const [p, feed] of read) {
      if (!feed.success) problems.push(feed.error);
      else {
        const name = p.builtIn ? p.name : followedName(p.base, feed.data.publisher.name);
        loaded.set(p.key, { publisher: { ...p, name }, feed: feed.data });
      }
    }
    const rebuilt = new Map<string, Receipt>();
    for (const receipt of saved.receipts) {
      const source = loaded.get(receipt.publisherKey);
      const copy = source && rebuildReceipt(receipt, source.publisher, source.feed);
      if (copy) rebuilt.set(receipt.id, copy);
    }
    // A record in use is not swapped for part of another.
    if (problems.length > 0 && !isBlank(this.record)) {
      return fail('invalid', ['Nothing was changed. Try again later.', ...problems].join(' '));
    }
    // Nothing is replaced unless something in the file could be confirmed.
    if (rebuilt.size === 0) {
      return fail('invalid', ['Nothing in that file could be confirmed.', ...problems].join(' '));
    }
    const receipts = [...new Map([...rebuilt.values()].map((r) => [r.id, r])).values()];
    const sources = [...loaded.values()].filter(
      (x) => !x.publisher.builtIn || receipts.some((r) => r.publisherKey === x.publisher.key),
    );
    const steps = rebuildSteps(saved.steps, rebuilt, this.newId, MAX_STEPS);
    // What this browser already knows outlives the file: positions and its own permissions.
    const { pins, watch } = this.record;
    this.clear();
    this.update(() => ({
      seen: saved.seen.slice(-MAX_SEEN),
      watch: watch.filter((o) => sources.some((x) => x.publisher.origin === o)),
      personName: saved.personName.slice(0, 60),
      phase: saved.phase,
      followed: sources
        .filter((x) => !x.publisher.builtIn)
        .map(({ publisher: { key, name, base } }) => ({ key, name, base })),
      pins: { ...pins, ...Object.fromEntries(sources.map((x) => [x.publisher.key, x.feed.pin])) },
      receipts,
      steps,
    }));
    for (const { publisher, feed } of sources) {
      this.feeds.set(publisher.key, feed);
      this.absorb(publisher, feed);
    }
    const report = this.report(
      sources.map((x) => x.publisher),
      new Map(sources.map((x) => [x.publisher.key, ok(x.feed)])),
    );
    this.update(() => ({ lastCheck: steps.length > 0 ? report : null }));
    return ok({ steps: steps.length, skipped: saved.receipts.length - rebuilt.size, problems });
  }

  /** Load the three demo organisations and plan one step around each. Replaces the record. */
  async startDemo(): Promise<DeskResult<true>> {
    const generation = this.generation;
    const targets = this.publishers().filter((p) => p.builtIn);
    const allowed = await this.allow(targets, 'collect what each one says today');
    if (!allowed.success) return allowed;
    const loaded = await Promise.all(
      targets.map(async (p) => [p, await this.load(p, 'now', generation, true)] as const),
    );
    if (generation !== this.generation) return this.superseded();
    // Nothing is replaced until every organisation has answered.
    for (const [, feed] of loaded) if (!feed.success) return feed;
    this.clear();
    this.update(() => ({ personName: 'Asha' }));
    for (const input of DEMO_STEPS) {
      const found = loaded.find(([p]) => p.key === input.publisherKey);
      const [publisher, feed] = found ?? [];
      const notice = feed?.success ? feed.data.notices.find((n) => n.noticeId === input.noticeId) : undefined;
      if (!publisher || !feed?.success || !notice)
        return fail('unknown-notice', 'The demo data is incomplete.');
      this.feeds.set(publisher.key, feed.data);
      this.update((r) => ({ pins: { ...r.pins, [publisher.key]: feed.data.pin } }));
      this.keep(publisher, notice, feed.data.keyFingerprint);
      const added = this.addStep(input);
      if (!added.success) return added;
    }
    return ok(true);
  }

  advanceWeek(): void {
    this.generation += 1;
    this.feeds.clear();
    this.update((r) => {
      // Followed sites have no time jump, so what was found about them still holds.
      const demo = new Set(this.config.publishers.map((p) => p.key as string));
      const followed = new Set(r.receipts.filter((x) => !demo.has(x.publisherKey)).map((x) => x.id));
      const kept = r.steps.filter((s) => followed.has(s.receiptId) && r.lastCheck?.results[s.id]);
      return {
        phase: 'week-later',
        lastCheck:
          r.lastCheck && kept.length > 0
            ? {
                ...r.lastCheck,
                results: Object.fromEntries(
                  kept.flatMap((s) => {
                    const result = r.lastCheck?.results[s.id];
                    return result ? [[s.id, result]] : [];
                  }),
                ),
              }
            : null,
      };
    });
  }

  /** Follow any site that publishes an errata.json. */
  async followSite(address: string): Promise<DeskResult<PublisherRef>> {
    const parsed = parseSiteBase(address);
    if (!parsed.success) return parsed;
    const base = parsed.data;
    const existing = this.publishers().find((p) => p.base === base);
    if (existing) return ok(existing);
    if (this.record.followed.length >= MAX_FOLLOWED)
      return fail('invalid', 'You already follow the most sites allowed.');
    const origin = new URL(base).origin;
    const candidate: PublisherRef = {
      key: `site:${base}`,
      name: new URL(base).host,
      base,
      origin,
      builtIn: false,
    };
    const generation = this.generation;
    const allowed = await this.allow([candidate], 'see whether it publishes notices');
    if (!allowed.success) return allowed;
    const feed = await this.load(candidate, this.record.phase, generation);
    if (!feed.success) return feed;
    const name = followedName(base, feed.data.publisher.name);
    const followed = { key: candidate.key, name, base };
    this.update((r) => ({ followed: [...r.followed, followed] }));
    return ok({ ...candidate, name: followed.name });
  }

  /** Show the protection working: an edited feed must be refused. */
  async testForgedFeed(): Promise<DeskResult<string>> {
    const publisher = this.publishers().find((p) => p.key === 'benefits');
    if (!publisher) return fail('unknown-publisher', 'The demo publisher is not configured.');
    const allowed = await this.allow([publisher], 'fetch a deliberately forged file');
    if (!allowed.success) return allowed;
    const fetched = await this.fetchJson(`${publisher.base}errata.forged.json`);
    if (!fetched.success) return fail(fetched.code, fetched.error);
    const verified = await verifyFeed(fetched.data);
    return verified.success
      ? fail('invalid', 'The forged file was accepted. This is a bug.')
      : ok(`Refused: ${verified.error}`);
  }

  setPersonName(name: string): void {
    this.update(() => ({ personName: name.slice(0, 60) }));
  }

  /** Words that must never be sent to another site. */
  privateTerms(): string[] {
    return this.record.personName.trim() ? [this.record.personName] : [];
  }

  private clear(): void {
    this.generation += 1;
    this.feeds.clear();
    this.update(() => emptyRecord());
  }

  private forgetChoices(): void {
    this.consent.forget();
    for (const listener of this.eraseListeners) listener();
  }

  reset(): void {
    this.store.clearAside();
    this.clear();
    this.forgetChoices();
  }

  exportRecord(): string {
    return JSON.stringify(this.record, null, 2);
  }
}
