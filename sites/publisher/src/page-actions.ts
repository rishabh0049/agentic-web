/**
 * What the assistant can do on an organisation's page, and what the visitor is asked before
 * the form is filled in or sent. All of it works on the same page state the visitor sees.
 */
import { formatDate } from '../../../src/kit/dates.ts';
import { assessImpact, type ImpactStatus } from '../../../src/kit/impact.ts';
import type { ActionDefinition, ReviewItem } from '../../../src/shared/runtime-types.ts';
import type { PageRequest, PageStore } from './page-store.ts';
import { list, text, type Field, type Service, type Values } from './services.ts';

/** A value as a person would read it. */
export function shown(field: Field, values: Values): string {
  if (field.kind === 'checks') return list(values, field.name).join(', ') || 'Nothing ticked';
  const value = text(values, field.name);
  return field.kind === 'date' && value ? formatDate(value) : value;
}

export interface RequestStatus {
  tone: 'good' | 'warn' | 'bad';
  label: string;
  detail: string;
  /** True when the request has to be changed to meet the current rule. */
  needsChange: boolean;
}

const LABELS: Record<ImpactStatus, [RequestStatus['tone'], string]> = {
  unchanged: ['good', 'Received'],
  'still-ok': ['good', 'Rule changed, still fine'],
  'action-needed': ['bad', 'Needs a new day'],
  review: ['warn', 'Rule changed'],
  withdrawn: ['bad', 'Rule withdrawn'],
  unverifiable: ['warn', 'Cannot check'],
};

/** The same rules the Care Desk uses, applied to what was sent from this page. */
export function requestStatus(store: PageStore, request: PageRequest): RequestStatus {
  const { service } = store;
  const check = service.check(request.values, request.sentOn);
  const impact = assessImpact(request.seenVersion, check, store.notice(), store.today());
  const [tone, label] = LABELS[impact.status];
  if (check.kind === 'required-items' && impact.status === 'action-needed')
    return { tone: 'warn', label: 'Still to bring', detail: impact.detail, needsChange: false };
  return { tone, label, detail: impact.detail, needsChange: tone === 'bad' };
}

function schema(service: Service, forSending: boolean) {
  const properties = Object.fromEntries(
    service.fields.map((field): [string, object] => {
      const about = { description: field.label };
      if (field.kind === 'checks')
        return [
          field.name,
          { ...about, type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 10 },
        ];
      if (field.kind === 'choice') return [field.name, { ...about, type: 'string', enum: field.options }];
      return [
        field.name,
        {
          ...about,
          type: 'string',
          ...(field.kind === 'date' ? { format: 'date' } : { maxLength: field.maxLength ?? 80 }),
          ...(forSending ? { minLength: 1 } : {}),
        },
      ];
    }),
  );
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...properties,
      replaces: {
        type: 'string',
        maxLength: 12,
        description: `Reference of a ${service.noun} already sent from this page, when this one changes it.`,
      },
    },
    ...(forSending ? { required: service.fields.filter((f) => !f.optional).map((f) => f.name) } : {}),
  };
}

export function pageActions(store: PageStore, organisation: string): ActionDefinition[] {
  const { service } = store;
  const sent = () =>
    store.getState().requests.map((request) => {
      const status = requestStatus(store, request);
      return { reference: request.reference, ...request.values, status: status.label, note: status.detail };
    });
  return [
    {
      name: 'get_page',
      description: `Read this page: today's date here, what the ${service.noun} form holds, and what was already sent in this visit.`,
      effect: 'read',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      execute: async () => {
        await store.ready();
        return {
          ok: true,
          organisation,
          today: store.today(),
          ...(service.offers ? { offers: service.offers } : {}),
          form: store.getState().draft,
          sent: sent(),
        };
      },
    },
    {
      name: service.fill,
      description: `Fill in the ${service.noun} form on this page without sending it. Use it only when the visitor asks for that, and give only what they told you. The browser shows what will be written and asks first.`,
      // A write, marked irreversible because the runtime asks before nothing less, and the
      // specification asks for the destination and arguments to be shown before a write.
      effect: 'irreversible',
      inputSchema: schema(service, false),
      execute: async (args) => {
        await store.ready();
        const { missing, wrong } = store.fill(args);
        return {
          ok: true,
          form: store.getState().draft,
          stillNeeded: missing.map((p) => p.message),
          problems: wrong.map((p) => p.message),
        };
      },
    },
    {
      name: service.send,
      description: `${service.sendLabel}. Sends it from this page after the visitor confirms in the browser.`,
      effect: 'irreversible',
      inputSchema: schema(service, true),
      execute: async (args) => {
        await store.ready();
        const result = store.send(args);
        return result.success
          ? { ok: true, reference: result.data.reference, sent: service.summary(result.data.values) }
          : { ok: false, reason: result.error };
      },
    },
  ];
}

export interface Review {
  title: string;
  message: string;
  details: [string, string][];
  technical: string;
  confirm: string;
  decline: string;
}

/** The exact call, and the site it acts on. */
const exactCall = (action: string, origin: string, args: Record<string, unknown>) =>
  JSON.stringify({ action, origin, arguments: args }, null, 2);

type Reviewed = { review: Review } | { refusal: string };

/** What the visitor is asked before the form is filled in for them, or why it cannot be. */
export async function reviewFill(
  store: PageStore,
  origin: string,
  args: Record<string, unknown>,
): Promise<Reviewed> {
  // The notice says how the items are spelled.
  await store.ready();
  const { service } = store;
  const values = store.clean(args);
  const given = service.fields.filter((field) => field.name in values);
  if (!given.some((field) => (values[field.name]?.length ?? 0) > 0))
    return { refusal: 'Nothing was filled in. Say what to put in the form.' };
  return {
    review: {
      title: 'Fill in this form?',
      message: 'Nothing is sent. You can change anything before you send it.',
      details: [
        ['Into', `The ${service.noun} form on this page`],
        ...given.map((field): [string, string] => [field.label, shown(field, values) || 'Left empty']),
        ...(values.replaces ? ([['Replaces', text(values, 'replaces')]] satisfies [string, string][]) : []),
      ],
      technical: exactCall(service.fill, origin, args),
      confirm: 'Fill it in',
      decline: "Don't fill it",
    },
  };
}

/** What the visitor is asked before a request is sent, or why it cannot be. */
export async function reviewSend(
  store: PageStore,
  organisation: string,
  origin: string,
  args: Record<string, unknown>,
): Promise<Reviewed> {
  await store.ready();
  const { service } = store;
  const values = store.clean(args);
  const problems = store.problems(values);
  if (problems.length > 0)
    return { refusal: `Nothing was sent. ${problems.map((p) => p.message).join(' ')}` };
  const rule = store.notice();
  const details: [string, string][] = [
    ['To', organisation],
    ...service.fields.map((field): [string, string] => [field.label, shown(field, values)]),
    ...(rule ? ([['Current rule', rule.statement]] satisfies [string, string][]) : []),
    ...(values.replaces ? ([['Replaces', text(values, 'replaces')]] satisfies [string, string][]) : []),
  ];
  return {
    review: {
      title: service.confirmTitle,
      message: service.confirmMessage,
      details,
      technical: exactCall(service.send, origin, args),
      confirm: service.sendLabel,
      decline: service.declineLabel,
    },
  };
}

export interface ReviewHooks {
  store: PageStore;
  organisation: string;
  ownOrigin: string;
  confirm: (review: Review) => Promise<boolean>;
  runtimeReview: (items: ReviewItem[]) => Promise<boolean>;
}

/** The runtime's question before this page's form is changed or sent, in the page's words. */
export function makeReview(hooks: ReviewHooks) {
  const { store, ownOrigin } = hooks;
  const { fill, send } = store.service;
  const isOwn = (item: ReviewItem) =>
    item.origin === ownOrigin && (item.action === fill || item.action === send);
  return async (items: ReviewItem[]): Promise<boolean> => {
    if (!items.some(isOwn)) return hooks.runtimeReview(items);
    const [item] = items;
    // One dialog shows one thing.
    if (items.length > 1 || !item) throw new Error('Nothing was done. Ask for one thing at a time.');
    const outcome =
      item.action === send
        ? await reviewSend(store, hooks.organisation, ownOrigin, item.arguments)
        : await reviewFill(store, ownOrigin, item.arguments);
    // Thrown, so that the assistant is told why instead of that the visitor declined.
    if ('refusal' in outcome) throw new Error(outcome.refusal);
    return hooks.confirm(outcome.review);
  };
}
