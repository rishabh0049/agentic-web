/**
 * The demo organisations are fictional and their notices carry fixed dates, so they are read
 * on a fixed calendar. Without it the walkthrough would stop working once those dates passed.
 * Sites a visitor follows are always read with the real clock.
 */
import { shiftDays } from '../kit/dates.ts';

export type Phase = 'now' | 'week-later';

export function demoDay(demoDate: string, phase: Phase): string {
  return phase === 'week-later' ? shiftDays(demoDate, 7) : demoDate;
}

/** Noon, so that the date reads the same in almost every time zone. */
export function demoClock(demoDate: string, phase: Phase): Date {
  return new Date(`${demoDay(demoDate, phase)}T12:00:00Z`);
}
