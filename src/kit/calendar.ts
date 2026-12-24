/**
 * Calendar files (RFC 5545). A publisher serves one next to its feed, so that a reader's own
 * calendar shows changes without this project ever being opened. The file is not signed: it
 * says "look", and the signed feed says what is true.
 */
import type { VerifiedFeed } from './feed.ts';

export interface CalendarEvent {
  /** Stays the same across versions, so that a moved date moves in the calendar. */
  uid: string;
  /** The day of an all-day event, "YYYY-MM-DD". */
  date: string;
  summary: string;
  description: string;
  /** When this content was set, as an ISO date-time. */
  stamp: string;
  sequence?: number;
  url?: string | undefined;
  /** Repeat every week, up to and including this day. */
  weeklyUntil?: string;
}

const LINE_BYTES = 75;
// Every control character except the line feed, which is escaped instead.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/g;
const encoder = new TextEncoder();

const escapeText = (value: string) =>
  value
    .replace(CONTROL, ' ')
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\n', '\\n');

/** Lines are at most 75 bytes. A longer one continues after a line break and a space. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  // Iterating by character never splits one that takes several bytes.
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > LINE_BYTES) {
      parts.push(part);
      part = ' ';
      size = 1;
    }
    part += character;
    size += bytes;
  }
  parts.push(part);
  return parts.join('\r\n');
}

const day = (date: string) => date.replaceAll('-', '');
const nextDay = (date: string) =>
  day(new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');

function eventLines(event: CalendarEvent): string[] {
  const summary = escapeText(event.summary);
  return [
    'BEGIN:VEVENT',
    `UID:${event.uid.replace(/[^\w@.-]/g, '-')}`,
    `DTSTAMP:${stamp(event.stamp)}`,
    `DTSTART;VALUE=DATE:${day(event.date)}`,
    `DTEND;VALUE=DATE:${nextDay(event.date)}`,
    `SEQUENCE:${event.sequence ?? 0}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    ...(event.url ? [`URL:${new URL(event.url).href}`] : []),
    'TRANSP:TRANSPARENT',
    ...(event.weeklyUntil ? [`RRULE:FREQ=WEEKLY;UNTIL=${day(event.weeklyUntil)}`] : []),
    // Nine in the morning of the day itself.
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${summary}`,
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
  ];
}

export function buildCalendar(name: string, events: readonly CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Errata//errata-kit//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    // How often a subscribed calendar is asked to look again. Apps may look less often.
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...events.flatMap(eventLines),
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** A publisher's calendar: every current deadline, and every notice and change as it was made. */
export function feedCalendar(feed: VerifiedFeed, options: { name?: string; url?: string } = {}): string {
  const { id, name } = feed.publisher;
  const link = options.url ? `\n\nSigned notices: ${options.url}` : '';
  const events: CalendarEvent[] = [];
  for (const notice of feed.notices) {
    if (notice.retracted || notice.kind !== 'deadline') continue;
    events.push({
      uid: `deadline-${notice.noticeId}@${id}.errata`,
      date: notice.value.date,
      summary: `${name}: ${notice.title}`,
      description: `${notice.statement}${link}`,
      stamp: notice.issuedAt,
      sequence: notice.version - 1,
      url: options.url,
    });
  }
  const said = new Map<string, { title: string; statement: string }>();
  for (const entry of feed.entries) {
    if (entry.type === 'rotate-key') continue;
    const before = said.get(entry.noticeId);
    if (entry.type !== 'retract') {
      said.set(entry.noticeId, { title: entry.title, statement: entry.statement });
    }
    const [label, text] =
      entry.type === 'publish'
        ? ['New', entry.statement]
        : entry.type === 'correct'
          ? ['Changed', `Now: ${entry.statement}\nBefore: ${before?.statement ?? ''}\nWhy: ${entry.reason}`]
          : ['Withdrawn', `${before?.statement ?? ''}\nThis no longer holds. Why: ${entry.reason}`];
    events.push({
      uid: `entry-${entry.sequence}@${id}.errata`,
      date: entry.issuedAt.slice(0, 10),
      summary: `${label}: ${said.get(entry.noticeId)?.title ?? entry.noticeId} (${name})`,
      description: `${text}${link}`,
      stamp: entry.issuedAt,
      url: options.url,
    });
  }
  return buildCalendar(options.name ?? name, events);
}
