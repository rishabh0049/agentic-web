/**
 * What one organisation's page holds: its verified notices, the form, and what was sent in
 * this visit. The visitor's clicks and the assistant's actions both go through here, so the
 * page always shows what the assistant did.
 */
import type { NoticeState, VerifiedFeed } from '../../../src/kit/feed.ts';
import { fail, ok, type Result } from '../../../src/kit/result.ts';
import { demoDay, type Phase } from '../../../src/shared/demo-calendar.ts';
import { checkOptions, normalise, problemsOf, type Problem, type Service, type Values } from './services.ts';

export type FeedState =
  { status: 'loading' } | { status: 'ready'; feed: VerifiedFeed } | { status: 'error'; message: string };

export interface PageRequest {
  reference: string;
  values: Values;
  /** The demo day it was sent, and the version of the rule it was sent under. */
  sentOn: string;
  seenVersion: number;
}

/** A change the visitor did not type, so that the page can bring it into view. */
export interface Touched {
  id: number;
  part: 'form' | 'request';
  fields: string[];
  reference?: string;
}

export interface PageState {
  /** The demo week that was asked for, and the one the notices on screen are from. */
  wanted: Phase;
  phase: Phase;
  feed: FeedState;
  draft: Values;
  problems: Problem[];
  requests: PageRequest[];
  touched: Touched | null;
}

export type ReadFeed = (phase: Phase) => Promise<Result<VerifiedFeed, 'unavailable'>>;

export class PageStore {
  readonly service: Service;
  private readonly read: ReadFeed;
  private readonly demoDate: string;
  private readonly listeners = new Set<() => void>();
  private loading: Promise<void> = Promise.resolve();
  private generation = 0;
  private sent = 0;
  private touches = 0;
  private state: PageState = {
    wanted: 'now',
    phase: 'now',
    feed: { status: 'loading' },
    draft: {},
    problems: [],
    requests: [],
    touched: null,
  };

  constructor(service: Service, read: ReadFeed, demoDate: string) {
    this.service = service;
    this.read = read;
    this.demoDate = demoDate;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): PageState => this.state;

  private set(patch: Partial<PageState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private touch(part: Touched['part'], fields: string[], reference?: string): Touched {
    this.touches += 1;
    return { id: this.touches, part, fields, ...(reference ? { reference } : {}) };
  }

  /** Read the notices of one demo week. A slower, older read never replaces a newer one. */
  load(wanted: Phase = this.state.wanted): Promise<void> {
    this.generation += 1;
    const generation = this.generation;
    this.set({ wanted });
    this.loading = this.read(wanted).then((result) => {
      if (generation !== this.generation) return;
      this.set({
        phase: wanted,
        feed: result.success
          ? { status: 'ready', feed: result.data }
          : { status: 'error', message: result.error },
        // A problem found under the old notices may no longer be one.
        problems: [],
      });
    });
    return this.loading;
  }

  /** Resolves once the newest read has finished. */
  async ready(): Promise<FeedState> {
    let awaited;
    do {
      awaited = this.loading;
      await awaited;
    } while (awaited !== this.loading);
    return this.state.feed;
  }

  today(): string {
    return demoDay(this.demoDate, this.state.phase);
  }

  notice(noticeId: string = this.service.notice.id): NoticeState | undefined {
    const { feed } = this.state;
    return feed.status === 'ready' ? feed.feed.notices.find((n) => n.noticeId === noticeId) : undefined;
  }

  /** Why these values cannot be sent. Nothing can be while the rules cannot be checked. */
  problems(values: Values): Problem[] {
    const found = problemsOf(this.service, values, this.notice(), this.today());
    if (this.state.feed.status !== 'ready')
      found.push({
        field: 'form',
        message: 'We cannot check our current rules, so nothing can be sent online. Please call us.',
      });
    const replaces = values.replaces;
    if (typeof replaces === 'string' && !this.state.requests.some((r) => r.reference === replaces))
      found.push({
        field: 'replaces',
        message: `There is no ${this.service.noun} ${replaces} on this page.`,
      });
    return found;
  }

  /** The visitor typing. */
  setValue(name: string, value: string | string[]): void {
    this.set({
      draft: { ...this.state.draft, [name]: value },
      problems: this.state.problems.filter((p) => p.field !== name),
    });
  }

  clean(input: Record<string, unknown>): Values {
    return normalise(this.service, input, checkOptions(this.notice()));
  }

  /** Fill in part of the form without sending it. Returns what is wrong or still empty. */
  fill(input: Record<string, unknown>): { missing: Problem[]; wrong: Problem[] } {
    const given = this.clean(input);
    const draft = { ...this.state.draft, ...given };
    const found = this.problems(draft);
    const isMissing = (p: Problem) => p.field !== 'form' && (draft[p.field]?.length ?? 0) === 0;
    const wrong = found.filter((p) => !isMissing(p));
    this.set({ draft, problems: wrong, touched: this.touch('form', Object.keys(given)) });
    return { missing: found.filter(isMissing), wrong };
  }

  send(input: Record<string, unknown>): Result<PageRequest, 'invalid'> {
    const values = this.clean(input);
    const problems = this.problems(values);
    if (problems.length > 0) {
      this.set({ draft: values, problems });
      return fail('invalid', problems.map((p) => p.message).join(' '));
    }
    const { replaces, ...kept } = values;
    this.sent += 1;
    const request: PageRequest = {
      reference: `${this.service.refPrefix}-${this.sent}`,
      values: kept,
      sentOn: this.today(),
      seenVersion: this.notice()?.version ?? 0,
    };
    this.set({
      draft: {},
      problems: [],
      requests: [request, ...this.state.requests.filter((r) => r.reference !== replaces)],
      touched: this.touch('request', [], request.reference),
    });
    return ok(request);
  }

  /** Put a sent request back into the form, to send it again with changes. */
  change(reference: string): void {
    const request = this.state.requests.find((r) => r.reference === reference);
    if (!request) return;
    this.set({
      draft: { ...request.values, replaces: reference },
      problems: [],
      touched: this.touch('form', [this.service.dateField]),
    });
  }

  keepAsSent(): void {
    this.set({ draft: {}, problems: [] });
  }

  cancel(reference: string): void {
    const { replaces, ...rest } = this.state.draft;
    this.set({
      requests: this.state.requests.filter((r) => r.reference !== reference),
      // A form that was changing this request now describes a new one.
      draft: replaces === reference ? rest : this.state.draft,
    });
  }
}
