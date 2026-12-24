import { daysBetween, formatDate, plural, shiftDays } from './dates.ts';
import type { NoticeState } from './feed.ts';

/** What the reader decided to do, in a form a rule can check. */
export type PlanCheck =
  | { kind: 'deadline'; actOn: string }
  | { kind: 'lead-time'; bookOn: string; eventOn: string }
  | { kind: 'required-items'; have: string[] }
  | { kind: 'text' };

export type ImpactStatus =
  'unchanged' | 'still-ok' | 'action-needed' | 'review' | 'withdrawn' | 'unverifiable';

export interface Impact {
  status: ImpactStatus;
  headline: string;
  detail: string;
}

/** Returns why the plan breaks the notice, or null with a note when it satisfies it. */
function evaluate(
  check: PlanCheck,
  notice: NoticeState,
  today: string,
): { broken: string } | { fine: string } | null {
  const passed = (date: string) => (date < today ? ' That date has passed, so check that you did it.' : '');
  if (notice.kind === 'deadline' && check.kind === 'deadline') {
    const late = daysBetween(notice.value.date, check.actOn);
    if (late > 0 && notice.value.date < today) {
      return {
        broken: `The deadline was ${formatDate(notice.value.date)} and has passed. Ask the organisation what can still be done.`,
      };
    }
    return late > 0
      ? {
          broken: `You planned to act on ${formatDate(check.actOn)}. The deadline is ${formatDate(notice.value.date)}, ${plural(late, 'day')} before that.`,
        }
      : {
          fine: `Your date, ${formatDate(check.actOn)}, is on or before the deadline of ${formatDate(notice.value.date)}.${passed(check.actOn)}`,
        };
  }
  if (notice.kind === 'lead-time' && check.kind === 'lead-time') {
    const given = daysBetween(check.bookOn, check.eventOn);
    const needs = plural(notice.value.days, 'day');
    if (given < 0) {
      return {
        broken: `You planned to book on ${formatDate(check.bookOn)}, after ${formatDate(check.eventOn)}.`,
      };
    }
    return given < notice.value.days
      ? {
          broken:
            `This needs ${needs} of notice. Booking on ${formatDate(check.bookOn)} gives ${plural(given, 'day')}.` +
            (shiftDays(check.eventOn, -notice.value.days) < today
              ? ' It is now too late to book for that date.'
              : ''),
        }
      : {
          fine: `This needs ${needs} of notice and your booking gives ${plural(given, 'day')}.${passed(check.bookOn)}`,
        };
  }
  if (notice.kind === 'required-items' && check.kind === 'required-items') {
    const have = new Set(check.have.map((item) => item.trim().toLowerCase()));
    const missing = notice.value.items.filter((item) => !have.has(item.trim().toLowerCase()));
    return missing.length > 0
      ? { broken: `Not on your list yet: ${missing.join(', ')}.` }
      : { fine: 'Your list covers everything that is required.' };
  }
  return null;
}

/**
 * Compare a plan with the current notice. `seenVersion` is the version the plan was made
 * from. No model is involved, so the same inputs always give the same answer.
 */
export function assessImpact(
  seenVersion: number,
  check: PlanCheck,
  current: NoticeState | undefined,
  /** Lets the result say when a planned date is already behind the reader. */
  today = '',
): Impact {
  if (!current) {
    return {
      status: 'unverifiable',
      headline: 'Cannot check this step',
      detail: 'The publisher no longer lists this notice. Ask them directly.',
    };
  }
  if (current.retracted) {
    return {
      status: 'withdrawn',
      headline: 'Withdrawn: do not rely on this',
      detail: current.change?.reason ?? 'The publisher withdrew this notice.',
    };
  }
  const changed = current.version > seenVersion;
  const outcome = evaluate(check, current, today);
  if (outcome && 'broken' in outcome) {
    return {
      status: 'action-needed',
      headline: changed ? 'Changed: redo this step' : 'This step does not meet the notice',
      detail: outcome.broken,
    };
  }
  if (changed) {
    return outcome
      ? { status: 'still-ok', headline: 'Changed, but your plan still works', detail: outcome.fine }
      : { status: 'review', headline: 'Changed: please read it', detail: current.statement };
  }
  return {
    status: 'unchanged',
    headline: 'No change',
    detail: outcome ? outcome.fine : 'The notice is the same as when you planned.',
  };
}
