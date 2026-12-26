import { useState } from 'react';

import { formatDate, daysBetween, shiftDays } from '../../../src/kit/dates.ts';
import type { Impact, ImpactStatus, PlanCheck } from '../../../src/kit/impact.ts';
import type { NoticeState } from '../../../src/kit/feed.ts';
import type { CareDesk } from './care-desk.ts';
import type { CareRecord, Receipt, Step } from './care-store.ts';
import { StepFields, type StepValues } from './step-fields.tsx';
import type { Notice, Run } from './use-run.ts';

const STATUS_LABEL: Record<ImpactStatus | 'planned', string> = {
  planned: 'Planned',
  unchanged: 'No change',
  'still-ok': 'Changed, still works',
  'action-needed': 'Redo this step',
  review: 'Read the change',
  withdrawn: 'Withdrawn',
  unverifiable: 'Cannot verify',
};

function describeCheck(check: PlanCheck): string {
  switch (check.kind) {
    case 'deadline':
      return `You act on ${formatDate(check.actOn)}`;
    case 'lead-time':
      return `You book on ${formatDate(check.bookOn)} for ${formatDate(check.eventOn)}`;
    case 'required-items':
      return check.have.length > 0 ? `You have: ${check.have.join(', ')}` : 'Nothing ticked yet';
    case 'text':
      return 'No date attached';
  }
}

/** Start the update form from dates that would satisfy the corrected notice and are still to come. */
function suggest(step: Step, receipt: Receipt, current: Receipt | undefined, today: string): StepValues {
  const values: StepValues = { title: step.title, actOn: '', eventOn: '', have: [] };
  const notice = current ?? receipt;
  if (step.check.kind === 'deadline' && notice.kind === 'deadline') {
    values.actOn =
      daysBetween(step.check.actOn, notice.value.date) < 0 ? notice.value.date : step.check.actOn;
  }
  if (step.check.kind === 'lead-time' && notice.kind === 'lead-time') {
    values.eventOn = step.check.eventOn;
    const latest = shiftDays(step.check.eventOn, -notice.value.days);
    values.actOn = step.check.bookOn > latest ? latest : step.check.bookOn;
  }
  if (step.check.kind === 'required-items') values.have = step.check.have;
  if (values.actOn < today) values.actOn = '';
  if (values.eventOn < today) values.eventOn = '';
  return values;
}

interface CardProps {
  desk: CareDesk;
  step: Step;
  receipt: Receipt;
  impact: Impact | undefined;
  update: NoticeState | undefined;
  busy: boolean;
  run: Run;
  setNotice: (notice: Notice) => void;
}

function StepCard({ desk, step, receipt, impact, update, busy, run, setNotice }: CardProps) {
  const [editing, setEditing] = useState(false);
  const status = impact?.status ?? 'planned';
  const readOnly = status === 'still-ok' || status === 'review';
  // The update form is shaped by the newest text, when one is known.
  const latest: Receipt | undefined = update && { ...receipt, ...update };
  const { today } = desk.calendarFor(receipt.publisherKey);
  const newest = latest ?? receipt;
  // No date can satisfy a deadline that has gone.
  const closed = newest.kind === 'deadline' && newest.value.date < today;
  const remove = () => {
    const removed = desk.removeStep(step.id);
    if (!removed) return;
    setNotice({
      kind: 'ok',
      text: 'Step removed.',
      action: {
        label: 'Undo',
        run: () => {
          if (!desk.restoreStep(removed))
            setNotice({ kind: 'error', text: 'Your record changed, so that cannot be undone.' });
        },
      },
    });
  };
  const submit = (values: StepValues) =>
    void run(
      () => desk.updateStep(step.id, values),
      () => 'Step updated against the current notice.',
    ).then((done) => done && setEditing(false));

  return (
    <li className={`card step status-${status}`} data-testid="step" data-status={status}>
      <div className="row between">
        <h3>{step.title}</h3>
        <span className="chip">{STATUS_LABEL[status]}</span>
      </div>
      <p className="muted">{describeCheck(step.check)}</p>
      <div className="change">
        <div>
          <span className="label">You were told</span>
          <p>{receipt.statement}</p>
          <small>
            {receipt.publisherName}, version {receipt.version}
          </small>
        </div>
        {update && (
          <div className="now">
            <span className="label">It now says</span>
            <p>
              <strong>{update.retracted ? 'This notice was withdrawn.' : update.statement}</strong>
            </p>
            {update.change && (
              <small>
                Why: {update.change.reason}
                {update.change.severity === 'urgent' ? ' (marked urgent)' : ''}
              </small>
            )}
          </div>
        )}
      </div>
      {impact && <p className="verdict">{impact.detail}</p>}
      {editing ? (
        <StepFields
          notice={latest ?? receipt}
          initial={suggest(step, receipt, latest, today)}
          today={today}
          askTitle={false}
          submitLabel="Save my new plan"
          busy={busy}
          onSubmit={submit}
        >
          <button type="button" className="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </StepFields>
      ) : (
        <div className="row">
          {status === 'action-needed' && !closed && (
            <button type="button" className="button primary" disabled={busy} onClick={() => setEditing(true)}>
              Update my plan
            </button>
          )}
          {readOnly && (
            <button
              type="button"
              className="button"
              disabled={busy}
              aria-label={`Got it: ${step.title}`}
              onClick={() => void run(() => desk.acknowledge(step.id))}
            >
              Got it
            </button>
          )}
          <button
            type="button"
            className="button quiet"
            disabled={busy}
            aria-label={`Remove step: ${step.title}`}
            onClick={remove}
          >
            Remove
          </button>
        </div>
      )}
    </li>
  );
}

export function Plan({
  desk,
  record,
  busy,
  run,
  setNotice,
}: {
  desk: CareDesk;
  record: CareRecord;
  busy: boolean;
  run: Run;
  setNotice: (notice: Notice) => void;
}) {
  return (
    <section aria-labelledby="plan-title">
      <h2 id="plan-title">Your plan</h2>
      {record.steps.length === 0 ? (
        <div className="empty">
          <p>No steps yet. Start the demo, or add your own below.</p>
          <p className="eyebrow">What a correction looks like</p>
          <div className="change">
            <div>
              <span className="label">You were told</span>
              <p>Apply by 26 March.</p>
            </div>
            <div className="now">
              <span className="label">It now says</span>
              <p>Apply by 5 March.</p>
            </div>
          </div>
        </div>
      ) : (
        <ul className="stack">
          {record.steps.map((step) => {
            const receipt = record.receipts.find((r) => r.id === step.receiptId);
            return (
              receipt && (
                <StepCard
                  key={step.id}
                  desk={desk}
                  step={step}
                  receipt={receipt}
                  impact={record.lastCheck?.results[step.id]}
                  update={record.corrections[receipt.id]}
                  busy={busy}
                  run={run}
                  setNotice={setNotice}
                />
              )
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** True once a newer version of the same notice is known. */
function isSuperseded(record: CareRecord, receipt: Receipt): boolean {
  return (
    Boolean(record.corrections[receipt.id]) ||
    record.receipts.some(
      (r) =>
        r.publisherKey === receipt.publisherKey &&
        r.noticeId === receipt.noticeId &&
        r.version > receipt.version,
    )
  );
}

export function Receipts({ record }: { record: CareRecord }) {
  if (record.receipts.length === 0) return null;
  return (
    <section aria-labelledby="receipts-title">
      <h2 id="receipts-title">What you were told</h2>
      <ul className="stack tiles">
        {record.receipts.map((r) => (
          <li
            key={r.id}
            className={isSuperseded(record, r) ? 'card receipt superseded' : 'card receipt'}
            data-testid="receipt"
          >
            <p className="eyebrow">{r.publisherName}</p>
            <p className="statement">{r.statement}</p>
            <p className="muted">
              Version {r.version}, saved {formatDate(r.savedAt)}
              {isSuperseded(record, r) ? ', since corrected' : ''}
            </p>
            <details>
              <summary>Proof: signature verified</summary>
              <dl className="facts mono">
                <dt>Signing key</dt>
                <dd>{r.keyFingerprint}</dd>
                <dt>Entry</dt>
                <dd>{r.entryHash}</dd>
              </dl>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
