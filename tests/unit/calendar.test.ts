import { beforeAll, describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

import { buildCalendar, feedCalendar } from '../../src/kit/calendar.ts';
import type { PrivateKeyJwk } from '../../src/kit/crypto.ts';
import { verifyFeed } from '../../src/kit/feed.ts';
import type { Feed } from '../../src/kit/types.ts';
import { correction, deadline, extend, leadTime, makeFeed, newKey, NOW } from './helpers.ts';

/** What a calendar app reads: continuation lines joined back up. */
const unfold = (calendar: string) => calendar.replaceAll('\r\n ', '');
const event = (summary: string) => ({
  uid: 'u@test',
  date: '2027-02-28',
  summary,
  description: 'd',
  stamp: '2027-01-01T10:00:00.000Z',
});

async function calendarOf(feed: Feed) {
  const verified = await verifyFeed(feed, { now: NOW });
  if (!verified.success) throw new Error(verified.error);
  return unfold(feedCalendar(verified.data));
}

const block = (calendar: string, uid: string) =>
  calendar.split('BEGIN:VEVENT').find((part) => part.includes(`UID:${uid}`));

describe('calendar files', () => {
  it('keeps every line short, whatever the text, and loses none of it', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (summary) => {
        const calendar = buildCalendar('n', [event(summary)]);
        for (const line of calendar.split('\r\n')) {
          expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
        }
        const lines = unfold(calendar).split('\r\n');
        // Text cannot add a line of its own, so it cannot add an event or a link.
        expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
        const written = lines.find((l) => l.startsWith('SUMMARY:'))!.slice('SUMMARY:'.length);
        expect(written.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c))).toBe(
          // eslint-disable-next-line no-control-regex
          summary.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' '),
        );
      }),
    );
  });

  it('escapes what the format would read as punctuation', () => {
    const calendar = unfold(buildCalendar('n', [event('a,b;c\\d\ne\r\nEND:VCALENDAR')]));
    expect(calendar).toContain('SUMMARY:a\\,b\\;c\\\\d\\ne \\nEND:VCALENDAR\r\n');
  });

  it('writes an all-day event that ends the next day', () => {
    const calendar = buildCalendar('n', [event('x')]);
    expect(calendar).toContain('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301');
    expect(calendar).toContain('DTSTAMP:20270101T100000Z');
    expect(calendar.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe("a publisher's calendar", () => {
  let key: PrivateKeyJwk;
  let feed: Feed;

  beforeAll(async () => {
    key = await newKey();
    feed = await makeFeed('county', key, deadline('2027-03-26'), leadTime(2));
  });

  it('moves the same event when a deadline moves', async () => {
    const uid = 'deadline-application-deadline@county.errata';
    expect(block(await calendarOf(feed), uid)).toContain('DTSTART;VALUE=DATE:20270326');
    const later = await calendarOf(await extend(feed, key, correction(deadline('2027-03-05'), 'Early.')));
    expect(block(later, uid)).toContain('DTSTART;VALUE=DATE:20270305');
    expect(block(later, uid)).toContain('SEQUENCE:1');
    expect(later).toContain('SUMMARY:Changed: Application deadline (Publisher county)');
    expect(later).toContain('Why: Early.');
  });

  it('drops a withdrawn deadline and says that it was withdrawn', async () => {
    const after = await calendarOf(
      await extend(feed, key, {
        type: 'retract',
        noticeId: 'application-deadline',
        reason: 'Ended.',
        severity: 'urgent',
      }),
    );
    expect(after).not.toContain('UID:deadline-');
    expect(after).toContain('SUMMARY:Withdrawn: Application deadline');
  });
});
