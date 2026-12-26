/**
 * An organisation's page can offer a date to watch. Nothing is read or saved until the
 * visitor has seen what it would add and said yes.
 */
import { formatDate } from '../../../src/kit/dates.ts';
import { fail } from '../../../src/kit/result.ts';
import type { ConsentGate } from '../../../src/shared/consent.ts';
import type { DialogContent } from '../../../src/shared/dialog.ts';
import type { Watched } from '../../../src/shared/watch-link.ts';
import { buildCheck, type CareDesk, type DeskResult, type PublisherRef } from './care-desk.ts';

export function watchQuestion(watched: Watched, publisher: PublisherRef): DialogContent {
  const date = watched.eventOn || watched.actOn;
  return {
    title: 'Add this to your plan?',
    message: `Errata will read ${publisher.name}'s public notices, keep a signed copy, and tell you if a correction changes this.`,
    details: [
      ['Step', watched.title],
      ['Organisation', publisher.name],
      ['Address', new URL(publisher.base).origin],
      ...(date ? ([['Date', formatDate(date)]] satisfies [string, string][]) : []),
      ...(watched.have.length > 0
        ? ([['Your list', watched.have.join(', ')]] satisfies [string, string][])
        : []),
    ],
    buttons: [
      { label: 'Add to my plan', value: 'yes', primary: true },
      { label: 'Not now', value: 'no' },
    ],
  };
}

export async function addWatched(
  desk: CareDesk,
  consent: ConsentGate,
  watched: Watched,
): Promise<DeskResult<string>> {
  const publisher = desk.publishers().find((p) => p.key === watched.publisher);
  if (!publisher) return fail('unknown-publisher', 'No such publisher.');
  // The question named this site, so this contact needs no second one.
  consent.grantOnce(new URL(publisher.base).origin);
  const saved = await desk.saveNotice(publisher.key, watched.noticeId);
  if (!saved.success) return saved;
  const { today } = desk.calendarFor(publisher.key);
  // A booking already made on an earlier day is watched from today.
  const actOn = saved.data.kind === 'lead-time' && watched.actOn < today ? today : watched.actOn;
  const input = {
    title: watched.title,
    publisherKey: publisher.key,
    noticeId: watched.noticeId,
    actOn,
    eventOn: watched.eventOn,
    have: watched.have,
  };
  const check = buildCheck(saved.data, input, today);
  const known =
    check.success &&
    desk
      .getState()
      .steps.some(
        (s) => s.receiptId === saved.data.id && JSON.stringify(s.check) === JSON.stringify(check.data),
      );
  return known ? fail('invalid', 'That is already in your plan.') : desk.addStep(input);
}
