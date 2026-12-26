/**
 * The one thing each organisation lets a visitor do on its website: the form, the rules a
 * request must meet, and what a later correction is checked against. Dates and items come
 * from the signed notice, never from this file.
 */
import { daysBetween, formatDate, isIsoDate, plural, shiftDays } from '../../../src/kit/dates.ts';
import type { NoticeState } from '../../../src/kit/feed.ts';
import type { PlanCheck } from '../../../src/kit/impact.ts';
import { isSafeText } from '../../../src/kit/text.ts';
import type { PublisherKey } from '../../../src/shared/site-config.ts';

export type Values = Record<string, string | string[]>;

export interface Problem {
  field: string;
  message: string;
}

export interface Field {
  name: string;
  label: string;
  kind: 'text' | 'date' | 'choice' | 'checks';
  /** The choices of a 'choice' field. A 'checks' field takes its items from the signed notice. */
  options?: readonly string[];
  optional?: boolean;
  /** Takes the whole row of the form. */
  wide?: boolean;
  maxLength?: number;
  autocomplete?: string;
  /** What to say when a needed field is empty. */
  missing: string;
}

export interface Service {
  noun: string;
  heading: string;
  intro: string;
  greeting: string;
  offers?: readonly { title: string; text: string }[];
  refPrefix: string;
  /** Names of the two page actions that change something. */
  fill: string;
  send: string;
  fields: readonly Field[];
  sendLabel: string;
  confirmTitle: string;
  confirmMessage: string;
  declineLabel: string;
  /** The signed notice a request rests on, and the field shown beside it. */
  notice: { id: string; field: string };
  /** The date that decides a request, when there is one. */
  dateField: string;
  /** The organisation's rules for that date. The others are checked for every service. */
  dateProblem: (date: string, notice: NoticeState | undefined, today: string) => string | null;
  /** What is checked again after a correction. */
  check: (values: Values, sentOn: string) => PlanCheck;
  /** What the visitor would watch in Errata. */
  stepTitle: (values: Values) => string;
  summary: (values: Values) => string;
}

export const text = (values: Values, name: string): string => {
  const value = values[name];
  return typeof value === 'string' ? value : '';
};

export const list = (values: Values, name: string): string[] => {
  const value = values[name];
  return Array.isArray(value) ? value : [];
};

const UNCHECKABLE = 'We cannot check the current rule, so this cannot be done online. Please call us.';

const weekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

const inUse = <K extends NoticeState['kind']>(notice: NoticeState | undefined, kind: K) =>
  notice && !notice.retracted && notice.kind === kind ? (notice as Extract<NoticeState, { kind: K }>) : null;

const benefits: Service = {
  noun: 'application',
  heading: 'Apply for home support',
  intro:
    'Tell us what would help and choose the day you will bring your documents to the office. It takes two minutes.',
  greeting:
    'I can fill in your home support application and send it once you confirm. Ask me about the closing date too.',
  offers: [
    { title: 'Meals delivered', text: 'A hot lunch brought to your door on weekdays.' },
    { title: 'Help around the house', text: 'Cleaning, laundry and shopping, a few hours a week.' },
    { title: 'Rides to appointments', text: 'We arrange them with Wrenfield Dial-a-Ride.' },
  ],
  refPrefix: 'HS',
  fill: 'fill_application',
  send: 'submit_application',
  fields: [
    {
      name: 'firstName',
      label: 'Your first name',
      kind: 'text',
      maxLength: 40,
      autocomplete: 'given-name',
      missing: 'Enter your first name.',
    },
    {
      name: 'help',
      label: 'What would help most',
      kind: 'choice',
      options: ['Meals delivered', 'Help around the house', 'Rides to appointments'],
      missing: 'Choose what would help most.',
    },
    {
      name: 'handInDate',
      label: 'Day you will bring your documents',
      kind: 'date',
      wide: true,
      missing: 'Choose the day you will bring your documents.',
    },
  ],
  sendLabel: 'Send application',
  confirmTitle: 'Send this application?',
  confirmMessage: 'It goes to Wrenfield Aging Services. This is a demo, so nothing leaves this page.',
  declineLabel: "Don't send it",
  notice: { id: 'application-deadline', field: 'handInDate' },
  dateField: 'handInDate',
  dateProblem: (date, notice, today) => {
    const deadline = inUse(notice, 'deadline');
    if (!deadline) return UNCHECKABLE;
    if (date < today) return 'Choose today or a later day.';
    if (date > deadline.value.date)
      return `Applications close on ${formatDate(deadline.value.date)}. Choose that day or earlier.`;
    return weekend(date) ? 'The office is open Monday to Friday.' : null;
  },
  check: (values) => ({ kind: 'deadline', actOn: text(values, 'handInDate') }),
  stepTitle: () => 'Bring my home support documents',
  summary: (values) => `${text(values, 'help')} for ${text(values, 'firstName')}`,
};

const clinic: Service = {
  noun: 'appointment',
  heading: 'Request an appointment',
  intro: 'Choose a day that suits you. We will confirm the time.',
  greeting: 'I can fill in an appointment request and send it once you confirm. Ask me what to bring, too.',
  refPrefix: 'CG',
  fill: 'fill_appointment',
  send: 'request_appointment',
  fields: [
    {
      name: 'firstName',
      label: "Patient's first name",
      kind: 'text',
      maxLength: 40,
      autocomplete: 'given-name',
      missing: "Enter the patient's first name.",
    },
    {
      name: 'reason',
      label: 'Reason for the visit',
      kind: 'choice',
      options: ['Check-up', 'Blood pressure review', 'Something new'],
      missing: 'Choose a reason for the visit.',
    },
    { name: 'date', label: 'Preferred day', kind: 'date', missing: 'Choose a day.' },
    {
      name: 'time',
      label: 'Time of day',
      kind: 'choice',
      options: ['Morning', 'Afternoon'],
      missing: 'Choose morning or afternoon.',
    },
    {
      name: 'bring',
      label: 'What you have ready',
      kind: 'checks',
      optional: true,
      wide: true,
      missing: '',
    },
  ],
  sendLabel: 'Request appointment',
  confirmTitle: 'Request this appointment?',
  confirmMessage: 'It goes to Cedar Grove Family Clinic. This is a demo, so nothing leaves this page.',
  declineLabel: "Don't request it",
  notice: { id: 'visit-documents', field: 'bring' },
  dateField: 'date',
  dateProblem: (date, _notice, today) => {
    if (date <= today) return 'Choose a day after today.';
    return weekend(date) ? 'The clinic sees patients Monday to Friday.' : null;
  },
  check: (values) => ({ kind: 'required-items', have: list(values, 'bring') }),
  stepTitle: () => 'Pack for my clinic visit',
  summary: (values) => `${text(values, 'reason')} for ${text(values, 'firstName')}`,
};

const transit: Service = {
  noun: 'ride',
  heading: 'Book a ride',
  intro: 'We collect you at your door and take you where you need to be.',
  greeting: 'I can fill in a ride booking and book it once you confirm. Ask me how far ahead to book, too.',
  refPrefix: 'DR',
  fill: 'fill_ride',
  send: 'book_ride',
  fields: [
    {
      name: 'firstName',
      label: "Rider's first name",
      kind: 'text',
      maxLength: 40,
      autocomplete: 'given-name',
      missing: "Enter the rider's first name.",
    },
    {
      name: 'pickup',
      label: 'Pick-up address',
      kind: 'text',
      maxLength: 80,
      autocomplete: 'street-address',
      missing: 'Enter where to pick you up.',
    },
    {
      name: 'destination',
      label: 'Going to',
      kind: 'choice',
      options: [
        'Cedar Grove Family Clinic',
        'Wrenfield Aging Services',
        'Wrenfield Market',
        'Wrenfield Library',
      ],
      missing: 'Choose where you are going.',
    },
    {
      name: 'time',
      label: 'Pick-up time',
      kind: 'choice',
      options: ['09:00', '10:30', '13:00', '14:30'],
      missing: 'Choose a pick-up time.',
    },
    {
      name: 'date',
      label: 'Day of the ride',
      kind: 'date',
      wide: true,
      missing: 'Choose the day of the ride.',
    },
  ],
  sendLabel: 'Book this ride',
  confirmTitle: 'Book this ride?',
  confirmMessage: 'It goes to Wrenfield Dial-a-Ride. This is a demo, so no vehicle is sent.',
  declineLabel: "Don't book it",
  notice: { id: 'ride-booking-notice', field: 'date' },
  dateField: 'date',
  dateProblem: (date, notice, today) => {
    const rule = inUse(notice, 'lead-time');
    if (!rule) return UNCHECKABLE;
    const { days } = rule.value;
    return daysBetween(today, date) < days
      ? `Rides need ${plural(days, 'day')} of notice. The earliest day is ${formatDate(shiftDays(today, days))}.`
      : null;
  },
  check: (values, sentOn) => ({ kind: 'lead-time', bookOn: sentOn, eventOn: text(values, 'date') }),
  stepTitle: (values) => `Ride to ${text(values, 'destination')}`,
  summary: (values) => `${text(values, 'destination')} at ${text(values, 'time')}`,
};

export const SERVICES: Record<PublisherKey, Service> = { benefits, clinic, transit };

/** The items a 'checks' field offers: whatever the signed notice says is needed. */
export function checkOptions(notice: NoticeState | undefined): string[] {
  return inUse(notice, 'required-items')?.value.items ?? [];
}

/**
 * Keep only this service's fields, trimmed. Ticked items take the notice's own spelling, so
 * that "photo id" from a chat ticks "Photo ID".
 */
export function normalise(service: Service, input: Record<string, unknown>, items: string[]): Values {
  const out: Values = {};
  for (const field of service.fields) {
    const value = input[field.name];
    if (field.kind === 'checks') {
      if (!Array.isArray(value)) continue;
      const given = value.filter((v): v is string => typeof v === 'string').map((v) => v.trim());
      out[field.name] = [
        ...new Set(given.map((v) => items.find((item) => item.toLowerCase() === v.toLowerCase()) ?? v)),
      ];
    } else if (typeof value === 'string') out[field.name] = value.trim();
  }
  const replaces = input.replaces;
  if (typeof replaces === 'string' && replaces.trim()) out.replaces = replaces.trim().toUpperCase();
  return out;
}

const empty = (value: string | string[] | undefined) => value === undefined || value.length === 0;

/** Everything that stops a request from being sent, one entry per field. */
export function problemsOf(
  service: Service,
  values: Values,
  notice: NoticeState | undefined,
  today: string,
): Problem[] {
  const problems: Problem[] = [];
  for (const field of service.fields) {
    const value = values[field.name];
    const report = (message: string) => problems.push({ field: field.name, message });
    if (empty(value)) {
      if (!field.optional) report(field.missing);
    } else if (field.kind === 'checks') {
      const known = checkOptions(notice);
      const other = list(values, field.name).find((item) => !known.includes(item));
      if (other !== undefined) report('That item is not on our list of things to bring.');
    } else if (typeof value !== 'string') {
      report(field.missing);
    } else if (field.kind === 'text' && !isSafeText(value, field.maxLength ?? 80)) {
      report(`Use up to ${field.maxLength ?? 80} ordinary characters.`);
    } else if (field.kind === 'choice' && !field.options?.includes(value)) {
      report(`Choose one of: ${field.options?.join(', ') ?? ''}.`);
    } else if (field.kind === 'date') {
      if (!isIsoDate(value)) report('Enter a real date.');
      else if (field.name === service.dateField) {
        const problem = service.dateProblem(value, notice, today);
        if (problem) report(problem);
      }
    }
  }
  return problems;
}
