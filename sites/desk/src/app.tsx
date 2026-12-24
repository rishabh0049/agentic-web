import {
  Component,
  StrictMode,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';

import { formatDate, plural } from '../../../src/kit/dates.ts';
import { demoDay } from '../../../src/shared/demo-calendar.ts';
import { keepFocus } from '../../../src/shared/focus.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { AddOwn } from './add-own.tsx';
import type { CareDesk } from './care-desk.ts';
import type { CareRecord } from './care-store.ts';
import { config, desk } from './instance.ts';
import { Plan, Receipts } from './plan.tsx';
import { Snackbar } from './snackbar.tsx';
import { useRun, type Run } from './use-run.ts';

// site.js and site-actions.js import these from app.js, so the page has exactly one desk.
export { config, consent, desk } from './instance.ts';

const STAGES = ['Collect answers', 'Make a plan', 'A week passes', 'Fix what broke'];

function stageOf(record: CareRecord): number {
  if (record.receipts.length === 0) return 0;
  if (record.steps.length === 0) return 1;
  return record.lastCheck ? 3 : 2;
}

function summary(record: CareRecord): { tone: string; text: string } | null {
  const report = record.lastCheck;
  if (!report) return null;
  const results = Object.values(report.results);
  const total = record.steps.length;
  if (total === 0) return null;
  const count = (...statuses: string[]) => results.filter((r) => statuses.includes(r.status)).length;
  const redo = count('action-needed', 'withdrawn');
  const unverified = count('unverifiable') + report.problems.length + report.stale.length;
  const unchecked = record.steps.filter((s) => !report.results[s.id]).length;
  if (redo > 0) return { tone: 'bad', text: `${redo} of ${plural(total, 'step')} must be redone.` };
  if (unverified > 0)
    return {
      tone: 'warn',
      text: 'Some notices could not be confirmed as current. Do not assume nothing changed.',
    };
  if (count('review') > 0) return { tone: 'warn', text: 'Something changed. Please read it.' };
  if (unchecked > 0) return { tone: 'warn', text: `${plural(unchecked, 'step')} not checked yet.` };
  if (Object.keys(record.corrections).length > 0)
    return { tone: 'good', text: 'Some notices changed, and your plan still works.' };
  return { tone: 'good', text: 'No corrections. Your plan rests on current notices.' };
}

/** Ask before replacing anything the visitor saved. */
async function confirmLoss(record: CareRecord, title: string, button: string): Promise<boolean> {
  if (record.receipts.length === 0 && record.followed.length === 0 && !record.personName) return true;
  const answer = await openDialog({
    title,
    message: 'This removes your saved record from this browser and cannot be undone.',
    buttons: [
      { label: button, value: 'yes', primary: true },
      { label: 'Keep it', value: 'no' },
    ],
  });
  return answer === 'yes';
}

/** The one button that moves the demo forward. */
function Guide({
  record,
  busy,
  run,
  target,
}: {
  record: CareRecord;
  busy: boolean;
  run: Run;
  target: CareDesk;
}) {
  const stage = stageOf(record);
  const waitingForWeek = record.phase === 'now';
  return (
    <div className="guide">
      <ol className="stages" aria-label="Demo progress">
        {STAGES.map((label, index) => (
          <li
            key={label}
            aria-current={index === stage ? 'step' : undefined}
            className={index < stage ? 'done' : ''}
          >
            {label}
          </li>
        ))}
      </ol>
      <div className="row">
        {record.steps.length === 0 && (
          <button
            type="button"
            className="button primary large"
            disabled={busy}
            onClick={() =>
              void confirmLoss(record, 'Replace your record with the demo?', 'Start the demo').then(
                (yes) =>
                  yes &&
                  run(
                    () => target.startDemo(),
                    () => 'Three answers saved and three steps planned.',
                  ),
              )
            }
          >
            Start the 1-minute demo
          </button>
        )}
        {record.steps.length > 0 && waitingForWeek && (
          <button
            type="button"
            className="button primary large"
            disabled={busy}
            onClick={() => {
              const restoreFocus = keepFocus();
              target.advanceWeek();
              restoreFocus();
            }}
          >
            Jump one week ahead
          </button>
        )}
        {record.steps.length > 0 && (
          <button
            type="button"
            className={waitingForWeek ? 'button large' : 'button primary large'}
            disabled={busy}
            onClick={() => void run(() => target.checkForCorrections())}
          >
            Check for corrections
          </button>
        )}
        {record.receipts.length > 0 && (
          <button
            type="button"
            className="button quiet"
            disabled={busy}
            onClick={() =>
              void confirmLoss(record, 'Start over?', 'Delete and start over').then(
                (yes) => yes && target.reset(),
              )
            }
          >
            Reset
          </button>
        )}
      </div>
      <p className="muted">
        The three demo organisations are fictional and follow their own calendar: for them, today is{' '}
        {formatDate(demoDay(config.demoDate, record.phase))}
        {record.phase === 'week-later' ? ', one week on' : ''}. Signatures and checks are real.
      </p>
    </div>
  );
}

function download(name: string, text: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function PrivacyCard({ record, target }: { record: CareRecord; target: CareDesk }) {
  const erase = async () => {
    const answer = await openDialog({
      title: 'Delete your whole record?',
      message: 'This removes it from this browser and cannot be undone.',
      buttons: [
        { label: 'Delete everything', value: 'yes', primary: true },
        { label: 'Keep it', value: 'no' },
      ],
    });
    if (answer === 'yes') target.reset();
  };
  return (
    <section className="card" aria-labelledby="privacy-title">
      <h2 id="privacy-title">Private to this browser</h2>
      <label>
        Who are you looking after?
        <input
          value={record.personName}
          maxLength={60}
          autoComplete="off"
          onChange={(e) => target.setPersonName(e.target.value)}
        />
      </label>
      <p className="muted">
        A request to another organisation that contains this name, an email address or a phone number is
        stopped before it leaves. What you type in the chat goes to your AI provider.
      </p>
      <div className="row">
        <button
          type="button"
          className="button"
          onClick={() => download('errata-record.json', target.exportRecord())}
        >
          Download my record
        </button>
        <button type="button" className="button quiet" onClick={() => void erase()}>
          Delete my record
        </button>
      </div>
    </section>
  );
}

function ForgeryTest({ busy, run, target }: { busy: boolean; run: Run; target: CareDesk }) {
  const [result, setResult] = useState('');
  return (
    <section className="card" aria-labelledby="forge-title">
      <h2 id="forge-title">Forgery check</h2>
      <p>One demo file has a single sentence edited after it was signed. Ask Errata to read it.</p>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const outcome = await target.testForgedFeed();
            if (outcome.success) setResult(outcome.data);
            return outcome;
          })
        }
      >
        Read the forged file
      </button>
      <p role="status" data-testid="forge-result">
        {result}
      </p>
    </section>
  );
}

function App() {
  const record = useSyncExternalStore(desk.subscribe, desk.getState);
  const { busy, notice, setNotice, run } = useRun();
  // Rises on each delete, so that messages and half-filled forms do not outlive the record.
  const [era, setEra] = useState(0);
  useEffect(
    () =>
      desk.onErase(() => {
        setNotice(null);
        setEra((n) => n + 1);
      }),
    [setNotice],
  );
  const dismiss = useCallback(() => setNotice(null), [setNotice]);
  const banner = summary(record);
  return (
    <>
      {busy && <div className="progress" aria-hidden="true" />}
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Know when an answer you relied on changes</h1>
        <p className="lead">
          Errata saves a signed copy of what each organisation told you. If one issues a correction, you see
          which of your plans it affects.
        </p>
        <Guide record={record} busy={busy} run={run} target={desk} />
      </section>
      <div className="toast" aria-live="polite">
        {notice && <Snackbar notice={notice} onClose={dismiss} />}
      </div>
      <div aria-live="polite">
        {desk.recovered && (
          <p className="banner warn">Your saved record could not be read, so a new one was started.</p>
        )}
        {desk.storageFailed && (
          <p className="banner warn">
            This browser is not saving data. Your record lasts until you close the page.
          </p>
        )}
        {banner && (
          <p className={`banner ${banner.tone}`} data-testid="summary">
            {banner.text}
          </p>
        )}
        {banner && record.lastCheck && (
          <p className="muted">Last checked {formatDate(record.lastCheck.checkedAt)}.</p>
        )}
        {record.lastCheck?.problems.map((p) => (
          <p key={p.publisherName} className="banner warn">
            {p.message}
          </p>
        ))}
        {record.lastCheck?.stale.map((name) => (
          <p key={name} className="banner warn">
            {name} has not refreshed its notices within the period it promised. Confirm with them directly.
          </p>
        ))}
      </div>
      <div className="columns">
        <Plan desk={desk} record={record} busy={busy} run={run} />
        <Receipts record={record} />
      </div>
      <div className="columns">
        <AddOwn key={era} desk={desk} record={record} busy={busy} run={run} />
        <div className="stack">
          <PrivacyCard record={record} target={desk} />
          <ForgeryTest busy={busy} run={run} target={desk} />
        </div>
      </div>
    </>
  );
}

/** A record that passes validation but cannot be shown must not lock the visitor out. */
class Recover extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="banner bad">
        <p>Your saved record could not be shown.</p>
        <button
          type="button"
          className="button"
          onClick={() => {
            desk.reset();
            location.reload();
          }}
        >
          Delete the record and reload
        </button>
      </div>
    );
  }
}

const root = document.querySelector('#app');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Recover>
        <App />
      </Recover>
    </StrictMode>,
  );
}
