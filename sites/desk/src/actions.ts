/** What the desk's agents can do. Everything that changes the record asks first. */
import { demoDay } from '../../../src/shared/demo-calendar.ts';
import type { ActionDefinition, ActionRegistry, ReviewItem } from '../../../src/shared/runtime-types.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import type { CareDesk, DeskResult } from './care-desk.ts';
import { saveReminders } from './reminders.ts';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const optionalList = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : undefined;

/** What a plan step takes from the visitor, whether it is new or being fixed. */
const dateProperties = {
  actOn: { type: 'string', format: 'date', description: 'Date the visitor will act or book, YYYY-MM-DD.' },
  eventOn: { type: 'string', format: 'date', description: 'Date of the ride or visit, YYYY-MM-DD.' },
  have: {
    type: 'array',
    maxItems: 30,
    items: { type: 'string', maxLength: 80 },
    description: 'Items the visitor already has, for a checklist notice.',
  },
};

function refused(result: { error: string }) {
  return { ok: false, reason: result.error };
}

function answer<T>(result: DeskResult<T>, onSuccess: (data: T) => object) {
  return result.success ? { ok: true, ...onSuccess(result.data) } : refused(result);
}

const noArguments = { type: 'object', properties: {}, additionalProperties: false };

export function deskActions(desk: CareDesk, config: SiteConfig): ActionDefinition[] {
  const publisher = {
    type: 'string',
    enum: config.publishers.map((p) => p.key),
    description: config.publishers.map((p) => `${p.key}: ${p.name}`).join('; '),
  };
  const noticeId = {
    type: 'string',
    enum: config.publishers.flatMap((p) => p.noticeIds),
    description: 'A notice id that the publisher lists.',
  };
  const newNotices = () =>
    (desk.getState().lastCheck?.news ?? []).map(({ publisherName, title, statement }) => ({
      publisher: publisherName,
      title,
      statement,
    }));
  return [
    {
      name: 'get_care_record',
      description:
        'Read what is saved in this browser: notices relied on, plan steps and the last correction check. Call it before answering about the plan.',
      effect: 'read',
      inputSchema: noArguments,
      execute: () => {
        const record = desk.getState();
        return {
          demoWeek: record.phase,
          todayForDemoOrganisations: demoDay(config.demoDate, record.phase),
          publisherPages: config.publishers.map((p) => ({ name: p.name, url: p.base })),
          savedNotices: record.receipts.map((r) => ({
            publisher: r.publisherName,
            noticeId: r.noticeId,
            version: r.version,
            statement: r.statement,
            nowSays: record.corrections[r.id]?.statement ?? null,
          })),
          lastCheckedAt: record.lastCheck?.checkedAt ?? null,
          newNotices: newNotices(),
          plan: record.steps.map((s) => ({
            stepId: s.id,
            title: s.title,
            restsOn: s.receiptId,
            check: s.check,
            lastResult: record.lastCheck?.results[s.id] ?? null,
          })),
        };
      },
    },
    {
      name: 'read_publisher_notices',
      description:
        "Fetch one publisher's signed notices and verify the signature. Asks the visitor before contacting the publisher. Changes nothing in the plan.",
      effect: 'read',
      inputSchema: {
        type: 'object',
        required: ['publisher'],
        additionalProperties: false,
        properties: { publisher },
      },
      execute: async (args) =>
        answer(await desk.readNotices(text(args.publisher)), ({ feed }) => ({
          stale: feed.stale,
          notices: feed.notices.map((n) => ({
            noticeId: n.noticeId,
            version: n.version,
            withdrawn: n.retracted,
            title: n.title,
            statement: n.statement,
            kind: n.kind,
          })),
        })),
    },
    {
      name: 'check_for_corrections',
      description:
        'Re-read every publisher the visitor relied on and report which plan steps are affected. The result is computed by rules; report it as given.',
      effect: 'read',
      inputSchema: noArguments,
      execute: async () =>
        answer(await desk.checkForCorrections(), (report) => ({
          steps: desk
            .getState()
            .steps.map((s) => ({ stepId: s.id, title: s.title, ...report.results[s.id] })),
          newNotices: newNotices(),
          couldNotVerify: report.problems,
          notRefreshedInTime: report.stale,
        })),
    },
    {
      name: 'save_notice',
      description:
        "Save a publisher's signed notice as something the visitor relies on. Call only when the visitor asks. The visitor confirms first.",
      effect: 'irreversible',
      inputSchema: {
        type: 'object',
        required: ['publisher', 'noticeId'],
        additionalProperties: false,
        properties: { publisher, noticeId },
      },
      execute: async (args) =>
        answer(await desk.saveNotice(text(args.publisher), text(args.noticeId)), (r) => ({
          saved: { noticeId: r.noticeId, version: r.version, statement: r.statement },
        })),
    },
    {
      name: 'add_plan_step',
      description:
        'Add a step that rests on a saved notice. Call only when the visitor asks. The visitor confirms first. Deadline notices need actOn. Lead-time notices need actOn (booking date) and eventOn.',
      effect: 'irreversible',
      inputSchema: {
        type: 'object',
        required: ['title', 'publisher', 'noticeId'],
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120, description: 'Short name of the step.' },
          publisher,
          noticeId,
          ...dateProperties,
        },
      },
      execute: (args) =>
        answer(
          desk.addStep({
            title: text(args.title),
            publisherKey: text(args.publisher),
            noticeId: text(args.noticeId),
            actOn: optionalText(args.actOn),
            eventOn: optionalText(args.eventOn),
            have: optionalList(args.have),
          }),
          () => ({ added: true }),
        ),
    },
    {
      name: 'update_plan_step',
      description:
        'Fix a plan step after a correction: give it new dates under the current notice. Take stepId from get_care_record. Deadline notices need actOn. Lead-time notices need actOn and eventOn. The visitor confirms first.',
      effect: 'irreversible',
      inputSchema: {
        type: 'object',
        required: ['stepId'],
        additionalProperties: false,
        properties: { stepId: { type: 'string', maxLength: 80 }, ...dateProperties },
      },
      execute: async (args) =>
        answer(
          await desk.updateStep(text(args.stepId), {
            actOn: optionalText(args.actOn),
            eventOn: optionalText(args.eventOn),
            have: optionalList(args.have),
          }),
          () => ({ updated: true }),
        ),
    },
    {
      name: 'add_calendar_reminders',
      description:
        "Save a calendar file with reminders before the visitor's planned dates and a weekly check. Use when they ask to be reminded. The visitor confirms first.",
      effect: 'irreversible',
      inputSchema: noArguments,
      execute: () =>
        saveReminders(desk, config.deskUrl)
          ? { ok: true, file: 'errata-reminders.ics', next: 'The visitor opens the file to add it.' }
          : { ok: false, reason: 'No date in the plan is still ahead.' },
    },
    {
      name: 'forget_everything',
      description: 'Delete every saved notice and plan step from this browser. The visitor confirms first.',
      effect: 'irreversible',
      inputSchema: noArguments,
      execute: () => {
        desk.reset();
        return { ok: true };
      },
    },
  ];
}

export function registerDeskActions(registry: ActionRegistry, desk: CareDesk, config: SiteConfig): void {
  for (const definition of deskActions(desk, config)) registry.register(definition);
}

export interface Review {
  title: string;
  message: string;
  details: [string, string][];
  technical: string;
  confirm: string;
  /** Origin the action will contact once confirmed, if any. */
  contacts?: string;
}

/** The dates a write would save, for the visitor to read before agreeing. */
function dateDetails(args: Record<string, unknown>): [string, string][] {
  const details: [string, string][] = [];
  if (args.actOn) details.push(['You act or book on', text(args.actOn)]);
  if (args.eventOn) details.push(['Needed on', text(args.eventOn)]);
  if (Array.isArray(args.have)) details.push(['You have', args.have.join(', ')]);
  return details;
}

/** The words of the confirmation dialog for one of the desk's own writes. */
export function describeWrite(item: ReviewItem, desk: CareDesk): Review | null {
  const args = item.arguments;
  const publisher = desk.publisher(text(args.publisher));
  const technical = `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(args, null, 2)}`;
  const who = publisher?.name ?? text(args.publisher);
  if (item.action === 'save_notice') {
    const known = desk.cachedNotice(text(args.publisher), text(args.noticeId));
    return {
      title: 'Rely on this notice?',
      message: publisher
        ? `Errata will contact ${publisher.origin}, check the signature and keep a copy in this browser.`
        : 'Errata will check the signature and keep a copy in this browser.',
      details: [
        ['Publisher', who],
        ['Notice', text(args.noticeId)],
        ...(known ? [['It says', known.statement] as [string, string]] : []),
      ],
      technical,
      confirm: 'Save the notice',
      ...(publisher ? { contacts: publisher.origin } : {}),
    };
  }
  if (item.action === 'add_plan_step') {
    const details: [string, string][] = [
      ['Step', text(args.title)],
      ['Publisher', who],
      ['Notice', text(args.noticeId)],
      ...dateDetails(args),
    ];
    return {
      title: 'Add this step to your plan?',
      message: 'It is saved only in this browser.',
      details,
      technical,
      confirm: 'Add the step',
    };
  }
  if (item.action === 'update_plan_step') {
    const { steps, receipts, corrections } = desk.getState();
    const step = steps.find((s) => s.id === args.stepId);
    const receipt = step && receipts.find((r) => r.id === step.receiptId);
    const origin = receipt && desk.publisher(receipt.publisherKey)?.origin;
    return {
      title: 'Change this step?',
      message: origin
        ? `Errata will contact ${origin}, check the newest notice and save your new dates.`
        : 'That step is not in your plan, so nothing will change.',
      details: [
        ['Step', step?.title ?? text(args.stepId)],
        ...(receipt
          ? ([
              ['Publisher', receipt.publisherName],
              [
                // Only a notice read as newer may be called what it says now.
                corrections[receipt.id] ? 'It now says' : 'You were told',
                (corrections[receipt.id] ?? receipt).statement,
              ],
            ] satisfies [string, string][])
          : []),
        ...dateDetails(args),
      ],
      technical,
      confirm: 'Change the step',
      ...(origin ? { contacts: origin } : {}),
    };
  }
  if (item.action === 'add_calendar_reminders') {
    return {
      title: 'Save calendar reminders?',
      message: 'A file with your step titles and dates is saved on this device. Nothing is sent anywhere.',
      details: [['Plan steps', String(desk.getState().steps.length)]],
      technical,
      confirm: 'Save the file',
    };
  }
  if (item.action === 'forget_everything') {
    const { receipts, steps } = desk.getState();
    return {
      title: 'Delete your whole record?',
      message: 'This removes it from this browser and cannot be undone.',
      details: [
        ['Saved notices', String(receipts.length)],
        ['Plan steps', String(steps.length)],
      ],
      technical,
      confirm: 'Delete everything',
    };
  }
  return null;
}
