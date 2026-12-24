/** The fictional organisations used in the demo. Nothing here describes a real service. */
import type { NoticeDraft, Severity } from '../src/kit/types.ts';
import type { PublisherKey } from '../src/shared/site-config.ts';

export type DemoCorrection = NoticeDraft & { reason: string; severity: Severity };

export interface DemoPublisher {
  key: PublisherKey;
  id: string;
  name: string;
  notices: NoticeDraft[];
  corrections: DemoCorrection[];
}

export const PUBLISHERS: DemoPublisher[] = [
  {
    key: 'benefits',
    id: 'wrenfield-aging',
    name: 'Wrenfield Aging Services',
    notices: [
      {
        noticeId: 'application-deadline',
        title: 'Home support application deadline',
        statement: 'Applications for the home support grant close on 26 March 2027.',
        kind: 'deadline',
        value: { date: '2027-03-26' },
      },
      {
        noticeId: 'office-hours',
        title: 'Walk-in office hours',
        statement: 'The office takes walk-ins on weekdays from 9:00 to 16:00.',
        kind: 'text',
        value: {},
      },
    ],
    corrections: [
      {
        noticeId: 'application-deadline',
        title: 'Home support application deadline',
        statement: 'Applications for the home support grant now close on 5 March 2027.',
        kind: 'deadline',
        value: { date: '2027-03-05' },
        reason: 'The county funding round now closes three weeks earlier.',
        severity: 'urgent',
      },
    ],
  },
  {
    key: 'clinic',
    id: 'cedar-grove-clinic',
    name: 'Cedar Grove Family Clinic',
    notices: [
      {
        noticeId: 'visit-documents',
        title: 'What to bring to a first visit',
        statement: 'Bring a photo ID, the insurance card and a current medication list.',
        kind: 'required-items',
        value: { items: ['Photo ID', 'Insurance card', 'Medication list'] },
      },
      {
        noticeId: 'refill-notice',
        title: 'Notice for repeat prescriptions',
        statement: 'Ask for a repeat prescription at least 5 days before you need it.',
        kind: 'lead-time',
        value: { days: 5 },
      },
    ],
    corrections: [],
  },
  {
    key: 'transit',
    id: 'wrenfield-dial-a-ride',
    name: 'Wrenfield Dial-a-Ride',
    notices: [
      {
        noticeId: 'ride-booking-notice',
        title: 'Notice needed to book a ride',
        statement: 'Book a door-to-door ride at least 2 days ahead.',
        kind: 'lead-time',
        value: { days: 2 },
      },
      {
        noticeId: 'service-area',
        title: 'Service area',
        statement: 'Rides are offered within the Wrenfield town limits.',
        kind: 'text',
        value: {},
      },
    ],
    corrections: [
      {
        noticeId: 'ride-booking-notice',
        title: 'Notice needed to book a ride',
        statement: 'Book a door-to-door ride at least 3 days ahead.',
        kind: 'lead-time',
        value: { days: 3 },
        reason: 'Fewer drivers are available on weekdays.',
        severity: 'important',
      },
    ],
  },
];
