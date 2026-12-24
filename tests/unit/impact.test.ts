import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

import type { NoticeState } from '../../src/kit/feed.ts';
import { assessImpact, type PlanCheck } from '../../src/kit/impact.ts';
import type { NoticeContent } from '../../src/kit/types.ts';

type Extra = Partial<{ retracted: boolean; change: NonNullable<NoticeState['change']> }>;
const notice = (content: NoticeContent, extra: Extra = {}): NoticeState => ({
  noticeId: 'n',
  version: 2,
  retracted: false,
  title: 'T',
  statement: 'S',
  issuedAt: '2027-01-01T00:00:00.000Z',
  entryHash: 'h',
  ...content,
  ...extra,
});

const date = (offset: number) =>
  new Date(Date.UTC(2027, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
const status = (check: PlanCheck, content: NoticeContent, seen = 1) =>
  assessImpact(seen, check, notice(content)).status;

describe('assessImpact', () => {
  it('treats acting on the deadline day as on time, and one day later as late', () => {
    const content: NoticeContent = { kind: 'deadline', value: { date: '2027-03-05' } };
    expect(status({ kind: 'deadline', actOn: '2027-03-05' }, content)).toBe('still-ok');
    expect(status({ kind: 'deadline', actOn: '2027-03-06' }, content)).toBe('action-needed');
    expect(status({ kind: 'deadline', actOn: '2027-03-05' }, content, 2)).toBe('unchanged');
    expect(status({ kind: 'deadline', actOn: '2027-03-06' }, content, 2)).toBe('action-needed');
  });

  it('is action-needed exactly when the date is after the deadline', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 900 }), fc.integer({ min: 0, max: 900 }), (due, act) => {
        const result = status(
          { kind: 'deadline', actOn: date(act) },
          { kind: 'deadline', value: { date: date(due) } },
        );
        expect(result === 'action-needed').toBe(act > due);
      }),
    );
  });

  it('is action-needed exactly when the booking gives too little notice', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), fc.integer({ min: -10, max: 60 }), (days, given) => {
        const result = status(
          { kind: 'lead-time', bookOn: date(100), eventOn: date(100 + given) },
          { kind: 'lead-time', value: { days } },
        );
        expect(result === 'action-needed').toBe(given < days);
      }),
    );
  });

  it('compares lists ignoring case and spaces', () => {
    const content: NoticeContent = {
      kind: 'required-items',
      value: { items: ['Photo ID', 'Insurance card'] },
    };
    expect(status({ kind: 'required-items', have: [' photo id ', 'INSURANCE CARD'] }, content)).toBe(
      'still-ok',
    );
    const missing = assessImpact(1, { kind: 'required-items', have: ['Photo ID'] }, notice(content));
    expect(missing.status).toBe('action-needed');
    expect(missing.detail).toContain('Insurance card');
  });

  it('asks the reader to read a change that no rule can judge', () => {
    expect(status({ kind: 'text' }, { kind: 'text', value: {} })).toBe('review');
    expect(status({ kind: 'text' }, { kind: 'text', value: {} }, 2)).toBe('unchanged');
  });

  it('never calls a withdrawn or missing notice fine', () => {
    const gone = notice({ kind: 'text', value: {} }, { retracted: true });
    expect(assessImpact(1, { kind: 'text' }, gone)).toMatchObject({ status: 'withdrawn' });
    expect(
      assessImpact(1, { kind: 'text' }, { ...gone, change: { reason: 'Ended.', severity: 'urgent' } }).detail,
    ).toBe('Ended.');
    expect(assessImpact(1, { kind: 'text' }, undefined).status).toBe('unverifiable');
  });
});
