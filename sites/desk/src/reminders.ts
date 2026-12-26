/**
 * Calendar reminders for the visitor's own plan. A correction can move a date earlier than
 * the one planned, so besides a reminder before each date there is a weekly one to check.
 */
import { buildCalendar, type CalendarEvent } from '../../../src/kit/calendar.ts';
import { localDate, shiftDays } from '../../../src/kit/dates.ts';
import { download } from '../../../src/shared/download.ts';
import type { CareDesk } from './care-desk.ts';
import type { CareRecord, Step } from './care-store.ts';

const DAYS_BEFORE = 3;
/** How long to keep checking when the plan has no date of its own. */
const UNDATED_DAYS = 84;

function actDate(step: Step): string | null {
  if (step.check.kind === 'deadline') return step.check.actOn;
  return step.check.kind === 'lead-time' ? step.check.bookOn : null;
}

/** Null when every date in the plan has passed, so there is nothing to be reminded of. */
export function planCalendar(
  record: CareRecord,
  options: {
    /** The visitor's own date. */
    today: string;
    /** The date by each publisher's calendar, which differs only for the fictional ones. */
    todayFor?: (publisherKey: string) => string;
    stamp: string;
    deskUrl: string;
  },
): string | null {
  const { today, stamp, deskUrl } = options;
  const events: CalendarEvent[] = [];
  const dates: string[] = [];
  let undated = false;
  for (const step of record.steps) {
    const date = actDate(step);
    if (!date) {
      undated = true;
      continue;
    }
    const receipt = record.receipts.find((r) => r.id === step.receiptId);
    const from = (receipt && options.todayFor?.(receipt.publisherKey)) ?? today;
    if (date < from) continue;
    dates.push(date);
    const told = receipt ? `\n\nYou were told: ${receipt.statement} (${receipt.publisherName})` : '';
    const description = `Check that nothing has changed before you do this:\n${deskUrl}${told}`;
    const before = [shiftDays(date, -DAYS_BEFORE), from].sort()[1] ?? from;
    if (before < date) {
      events.push({
        uid: `check-${step.id}@errata`,
        date: before,
        summary: `Check before you act: ${step.title}`,
        description,
        stamp,
        url: deskUrl,
      });
    }
    events.push({
      uid: `step-${step.id}@errata`,
      date,
      summary: step.title,
      description,
      stamp,
      url: deskUrl,
    });
  }

  // A step with no date of its own keeps the weekly check going too.
  if (undated) dates.push(shiftDays(today, UNDATED_DAYS));
  const last = dates.sort().at(-1);
  const first = shiftDays(today, 7);
  if (last && first <= last) {
    events.push({
      uid: 'weekly-check@errata',
      date: first,
      weeklyUntil: last,
      summary: 'Check Errata for changes',
      description: `Open Errata and check your plan:\n${deskUrl}`,
      stamp,
      url: deskUrl,
    });
  }
  return events.length > 0 ? buildCalendar('My Errata reminders', events) : null;
}

/** Download the reminders for the plan as it stands. False when no date is still ahead. */
export function saveReminders(desk: CareDesk, deskUrl: string, now = new Date()): boolean {
  const calendar = planCalendar(desk.getState(), {
    today: localDate(now),
    todayFor: (key) => desk.calendarFor(key).today,
    stamp: now.toISOString(),
    deskUrl,
  });
  if (calendar) download('errata-reminders.ics', calendar, 'text/calendar');
  return calendar !== null;
}
