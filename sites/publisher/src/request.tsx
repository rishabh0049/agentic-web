/** The form, the rule beside it, and what was sent in this visit. */
import { useEffect, useRef, type SyntheticEvent } from 'react';

import { correctionsOf } from '../../../src/kit/corrections.ts';
import { formatDate } from '../../../src/kit/dates.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { watchLink } from '../../../src/shared/watch-link.ts';
import { config, organisation, service, store } from './instance.ts';
import { requestStatus, shown } from './page-actions.ts';
import type { PageRequest, PageState } from './page-store.ts';
import { checkOptions, list, text, type Field } from './services.ts';

/** The signed rule that governs a field, with what it said before if it was corrected. */
function Rule({ id, state }: { id: string; state: PageState }) {
  if (state.feed.status !== 'ready') {
    return (
      <p id={id} className="rule">
        {state.feed.status === 'loading'
          ? 'Checking the current rule…'
          : 'The current rule cannot be checked right now.'}
      </p>
    );
  }
  const notice = store.notice();
  if (!notice) return null;
  const correction = correctionsOf(state.feed.feed).find((c) => c.noticeId === notice.noticeId);
  return (
    <div id={id} className="rule">
      {correction && (
        <p className="slip" data-testid="slip">
          <strong>Corrected {formatDate(correction.issuedAt)}.</strong> It said: <s>{correction.before}</s>
        </p>
      )}
      <p>
        {notice.retracted ? 'This rule was withdrawn.' : notice.statement}{' '}
        <span className="signed">Signed notice, version {notice.version}</span>
      </p>
    </div>
  );
}

function FieldRow({ field, state }: { field: Field; state: PageState }) {
  const id = `field-${field.name}`;
  const problem = state.problems.find((p) => p.field === field.name);
  const governs = service.notice.field === field.name;
  const described =
    [governs ? `${id}-rule` : '', problem ? `${id}-problem` : ''].filter(Boolean).join(' ') || undefined;
  const shared = {
    id,
    name: field.name,
    'aria-describedby': described,
    'aria-invalid': problem ? (true as const) : undefined,
  };
  const value = text(state.draft, field.name);

  let control;
  if (field.kind === 'checks') {
    const ticked = list(state.draft, field.name);
    control = (
      <fieldset aria-describedby={described}>
        <legend>{field.label}</legend>
        {checkOptions(store.notice()).map((item) => (
          <label key={item} className="check">
            <input
              type="checkbox"
              checked={ticked.includes(item)}
              onChange={(e) =>
                store.setValue(
                  field.name,
                  e.target.checked ? [...ticked, item] : ticked.filter((t) => t !== item),
                )
              }
            />
            {item}
          </label>
        ))}
      </fieldset>
    );
  } else {
    control = (
      <>
        <label htmlFor={id}>{field.label}</label>
        {field.kind === 'choice' ? (
          <select {...shared} value={value} onChange={(e) => store.setValue(field.name, e.target.value)}>
            <option value="">Choose…</option>
            {field.options?.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        ) : (
          <input
            {...shared}
            type={field.kind === 'date' ? 'date' : 'text'}
            min={field.kind === 'date' ? store.today() : undefined}
            maxLength={field.maxLength}
            autoComplete={field.autocomplete ?? 'off'}
            value={value}
            onChange={(e) => store.setValue(field.name, e.target.value)}
          />
        )}
      </>
    );
  }

  return (
    <div className={field.wide ? 'field wide' : 'field'} data-field={field.name}>
      {control}
      {governs && <Rule id={`${id}-rule`} state={state} />}
      {problem && (
        <p id={`${id}-problem`} className="problem">
          {problem.message}
        </p>
      )}
    </div>
  );
}

/** Bring into view what was changed for the visitor, and let it glow for a moment. */
function useShowTouched(state: PageState, form: React.RefObject<HTMLFormElement | null>) {
  const { touched } = state;
  useEffect(() => {
    if (!touched) return;
    const parts =
      touched.part === 'request'
        ? [document.querySelector<HTMLElement>(`[data-reference="${touched.reference ?? ''}"]`)]
        : touched.fields.map((name) => form.current?.querySelector<HTMLElement>(`[data-field="${name}"]`));
    const found = parts.filter((part): part is HTMLElement => Boolean(part));
    for (const part of found) {
      part.classList.remove('just-changed');
      // Asking for the layout makes the animation start again.
      part.getBoundingClientRect();
      part.classList.add('just-changed');
    }
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    found[0]?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  }, [touched, form]);
}

export function RequestForm({ state }: { state: PageState }) {
  const form = useRef<HTMLFormElement>(null);
  useShowTouched(state, form);
  const replaces = text(state.draft, 'replaces');
  const general = state.problems.filter((p) => p.field === 'form' || p.field === 'replaces');
  const last = state.touched?.part === 'request' ? state.touched.reference : undefined;
  const justSent = Object.keys(state.draft).length === 0 && state.requests.some((r) => r.reference === last);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const result = store.send(store.getState().draft);
    if (!result.success)
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus());
  };

  return (
    <form ref={form} className="card request-form" noValidate onSubmit={submit}>
      {replaces && (
        <p className="banner info replacing">
          <span>Changing {replaces}.</span>
          <button type="button" className="button quiet" onClick={() => store.keepAsSent()}>
            Keep it as it was
          </button>
        </p>
      )}
      <div className="fields">
        {service.fields.map((field) => (
          <FieldRow key={field.name} field={field} state={state} />
        ))}
      </div>
      {general.map((p) => (
        <p key={p.message} className="problem">
          {p.message}
        </p>
      ))}
      <div className="row">
        <button type="submit" className="button primary large" disabled={state.feed.status !== 'ready'}>
          {service.sendLabel}
        </button>
        <p role="status" className="sent-note">
          {justSent ? `Sent. Your reference is ${last ?? ''}.` : ''}
        </p>
      </div>
      <p className="muted">Demo: use made-up details. They stay on this page until you reload it.</p>
    </form>
  );
}

/** Back to the form, with the keyboard on the day that has to change. */
function changeRequest(reference: string): void {
  store.change(reference);
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`#field-${service.dateField}`)?.focus({ preventScroll: true }),
  );
}

function Sent({ request }: { request: PageRequest }) {
  const status = requestStatus(store, request);
  const check = service.check(request.values, request.sentOn);
  const link = watchLink(config.deskUrl, {
    publisher: organisation.key,
    noticeId: service.notice.id,
    title: service.stepTitle(request.values),
    actOn: check.kind === 'deadline' ? check.actOn : check.kind === 'lead-time' ? check.bookOn : '',
    eventOn: check.kind === 'lead-time' ? check.eventOn : '',
    have: check.kind === 'required-items' ? check.have : [],
  });
  const cancel = async () => {
    const answer = await openDialog({
      title: `Cancel ${request.reference}?`,
      message: 'It is removed from this page.',
      buttons: [
        { label: 'Cancel it', value: 'yes', primary: true },
        { label: 'Keep it', value: 'no' },
      ],
    });
    if (answer === 'yes') store.cancel(request.reference);
  };
  return (
    <li className={`card sent-card ${status.tone}`} data-testid="sent" data-reference={request.reference}>
      <div className="row between">
        <h4>
          <span className="reference">{request.reference}</span> {service.summary(request.values)}
        </h4>
        <span className={`tag ${status.tone}`}>{status.label}</span>
      </div>
      <dl className="facts">
        {service.fields.map((field) => (
          <div key={field.name}>
            <dt>{field.label}</dt>
            <dd>{shown(field, request.values)}</dd>
          </div>
        ))}
      </dl>
      <p className="verdict">{status.detail}</p>
      <div className="row">
        {status.needsChange && (
          <button type="button" className="button primary" onClick={() => changeRequest(request.reference)}>
            Choose a new day
          </button>
        )}
        <a className="button" href={link} target="_blank" rel="noopener">
          Watch this date in Errata
        </a>
        <button type="button" className="button quiet" onClick={() => void cancel()}>
          Cancel
        </button>
      </div>
    </li>
  );
}

export function RequestSection({ state }: { state: PageState }) {
  const aside =
    state.feed.status === 'ready'
      ? state.feed.feed.notices.filter((n) => n.noticeId !== service.notice.id && !n.retracted)
      : [];
  return (
    <>
      <h2 id="request-title">{service.heading}</h2>
      <p className="lead">{service.intro}</p>
      <div className="request-layout">
        <RequestForm state={state} />
        {aside.length > 0 && (
          <aside className="good-to-know" aria-labelledby="know-title">
            <h3 id="know-title">Good to know</h3>
            {aside.map((n) => (
              <p key={n.noticeId}>
                <strong>{n.title}.</strong> {n.statement}
              </p>
            ))}
          </aside>
        )}
      </div>
      {state.requests.length > 0 && (
        <section className="sent" aria-labelledby="sent-title">
          <h3 id="sent-title">Sent in this visit</h3>
          <ul className="stack">
            {state.requests.map((request) => (
              <Sent key={request.reference} request={request} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
