/** The browser publishing page. It has no assistant and contacts no other site. */
import { StrictMode, useEffect, useState, type SyntheticEvent } from 'react';
import { createRoot } from 'react-dom/client';

import { formatDate } from '../../../src/kit/dates.ts';
import { replay, type NoticeState } from '../../../src/kit/feed.ts';
import type { NoticeKind, Severity } from '../../../src/kit/types.ts';
import { LIMITS } from '../../../src/kit/validate.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { download } from '../../../src/shared/download.ts';
import { errorText, logError } from '../../../src/shared/logger.ts';
import {
  EMPTY_FORM,
  openStudio,
  renew,
  saveNoticeEntry,
  slug,
  startStudio,
  studioFiles,
  withdrawNotice,
  type NoticeForm,
  type Studio,
  type StudioResult,
} from './publish-model.ts';

type Apply = (work: () => Promise<StudioResult>, done: string) => Promise<boolean>;

/** A correction signed on an old copy forks the history, and readers then refuse the file. */
async function confirmLatest(studio: Studio): Promise<StudioResult> {
  const { entries, issuedAt } = studio.feed;
  const last = entries.at(-1);
  const latest = last && last.type !== 'rotate-key' ? last.noticeId : 'none';
  const answer = await openDialog({
    title: 'Is this the file on your website now?',
    message:
      'Signing an older copy would make every reader refuse your notices. Compare these with the errata.json you serve.',
    details: [
      ['Entries', String(entries.length)],
      ['Last signed', formatDate(issuedAt)],
      ['Latest notice changed', latest],
    ],
    buttons: [
      { label: 'Yes, it is the live file', value: 'yes', primary: true },
      { label: 'No, go back', value: 'no' },
    ],
  });
  return answer === 'yes'
    ? { success: true, data: studio }
    : { success: false, code: 'invalid', error: 'Open the copy that is on your website.' };
}

function Start({ apply, busy }: { apply: Apply; busy: boolean }) {
  const [name, setName] = useState('');
  const [id, setId] = useState<string | null>(null);
  const [files, setFiles] = useState<{ feed?: File; key?: File }>({});
  const shortName = id ?? slug(name);

  const create = (event: SyntheticEvent) => {
    event.preventDefault();
    void apply(() => startStudio(shortName, name, new Date()), 'Key made. Download it before anything else.');
  };
  const open = (event: SyntheticEvent) => {
    event.preventDefault();
    const { feed, key } = files;
    if (!feed || !key) return;
    void apply(async () => {
      // Larger than any real file: not read into memory at all.
      if (feed.size > LIMITS.feedBytes || key.size > 4096) return openStudio('', '');
      const opened = await openStudio(await feed.text(), await key.text());
      return opened.success ? confirmLatest(opened.data) : opened;
    }, 'Opened. Changes are signed with your key.');
  };

  return (
    <div className="columns">
      <form className="card" aria-labelledby="new-title" onSubmit={create}>
        <h2 id="new-title">Start a new file</h2>
        <label>
          Organisation name
          <input required maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Short name, which never changes
          <input
            required
            maxLength={64}
            pattern="[a-z0-9][a-z0-9\-]*"
            value={shortName}
            onChange={(e) => setId(e.target.value)}
          />
        </label>
        <div className="row">
          <button type="submit" className="button primary" disabled={busy}>
            Create my signing key
          </button>
        </div>
      </form>
      <form className="card" aria-labelledby="open-title" onSubmit={open}>
        <h2 id="open-title">Continue with your files</h2>
        <label>
          Your errata.json
          <input
            type="file"
            required
            accept=".json,application/json"
            onChange={(e) => setFiles((f) => ({ ...f, feed: e.target.files?.[0] }))}
          />
        </label>
        <label>
          Your key file
          <input
            type="file"
            required
            accept=".json,application/json"
            onChange={(e) => setFiles((f) => ({ ...f, key: e.target.files?.[0] }))}
          />
        </label>
        <div className="row">
          <button type="submit" className="button" disabled={busy}>
            Open
          </button>
        </div>
      </form>
    </div>
  );
}

interface EditorProps {
  studio: Studio;
  /** The notice being corrected, or null for a new one. */
  correcting: NoticeState | null;
  apply: Apply;
  busy: boolean;
  onDone: () => void;
}

function formFor(notice: NoticeState | null): NoticeForm {
  if (!notice) return EMPTY_FORM;
  const { title, statement, kind } = notice;
  return {
    ...EMPTY_FORM,
    title,
    statement,
    kind,
    date: notice.kind === 'deadline' ? notice.value.date : '',
    days: notice.kind === 'lead-time' ? String(notice.value.days) : '',
    items: notice.kind === 'required-items' ? notice.value.items.join('\n') : '',
  };
}

function Editor({ studio, correcting, apply, busy, onDone }: EditorProps) {
  const [form, setForm] = useState(() => formFor(correcting));
  const set = (change: Partial<NoticeForm>) => setForm((f) => ({ ...f, ...change }));
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    void apply(
      () => saveNoticeEntry(studio, form, correcting?.noticeId ?? null, new Date()),
      correcting ? 'Correction signed. Download the new files.' : 'Notice signed. Download the new files.',
    ).then((done) => {
      if (!done) return;
      setForm(EMPTY_FORM);
      onDone();
    });
  };

  return (
    <form className="card step-form" aria-labelledby="editor-title" onSubmit={submit}>
      <h2 id="editor-title">{correcting ? `Correct “${correcting.title}”` : 'Add a notice'}</h2>
      <label>
        Title
        <input
          required
          maxLength={LIMITS.title}
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
        />
      </label>
      <label>
        What it says
        <textarea
          required
          rows={3}
          maxLength={LIMITS.statement}
          value={form.statement}
          onChange={(e) => set({ statement: e.target.value })}
        />
      </label>
      <label>
        Kind
        <select
          value={form.kind}
          disabled={correcting !== null}
          onChange={(e) => set({ kind: e.target.value as NoticeKind })}
        >
          <option value="deadline">A closing date</option>
          <option value="lead-time">How far ahead to ask</option>
          <option value="required-items">What to bring</option>
          <option value="text">Something else</option>
        </select>
      </label>
      {form.kind === 'deadline' && (
        <label>
          Closing date
          <input type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
      )}
      {form.kind === 'lead-time' && (
        <label>
          Days ahead
          <input
            type="number"
            required
            min={0}
            max={LIMITS.leadDays}
            value={form.days}
            onChange={(e) => set({ days: e.target.value })}
          />
        </label>
      )}
      {form.kind === 'required-items' && (
        <label>
          What to bring, one per line
          <textarea required rows={4} value={form.items} onChange={(e) => set({ items: e.target.value })} />
        </label>
      )}
      {correcting && (
        <>
          <label>
            Why it changed
            <input
              required
              maxLength={LIMITS.reason}
              value={form.reason}
              onChange={(e) => set({ reason: e.target.value })}
            />
          </label>
          <label>
            How serious
            <select value={form.severity} onChange={(e) => set({ severity: e.target.value as Severity })}>
              <option value="info">For information</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
        </>
      )}
      <div className="row">
        <button type="submit" className="button primary" disabled={busy}>
          {correcting ? 'Sign the correction' : 'Sign and add'}
        </button>
        {correcting && (
          <button type="button" className="button" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function Notices({
  studio,
  apply,
  busy,
  onCorrect,
}: {
  studio: Studio;
  apply: Apply;
  busy: boolean;
  onCorrect: (notice: NoticeState) => void;
}) {
  const [withdrawing, setWithdrawing] = useState('');
  const [reason, setReason] = useState('');
  const replayed = replay(studio.feed.entries);
  const notices = replayed.success ? replayed.data : [];

  const withdraw = (event: SyntheticEvent) => {
    event.preventDefault();
    void apply(
      () => withdrawNotice(studio, withdrawing, reason, new Date()),
      'Withdrawal signed. Download the new files.',
    ).then((done) => {
      if (!done) return;
      setWithdrawing('');
      setReason('');
    });
  };

  return (
    <section aria-labelledby="list-title">
      <h2 id="list-title">Your notices</h2>
      {notices.length === 0 && <p className="empty">None yet. Add one with the form.</p>}
      <ul className="stack">
        {notices.map((n) => (
          <li key={n.noticeId} className="card" data-testid="own-notice">
            <h3>{n.title}</h3>
            <p>{n.retracted ? 'Withdrawn.' : n.statement}</p>
            <p className="muted">Version {n.version}</p>
            {!n.retracted && withdrawing !== n.noticeId && (
              <div className="row">
                <button
                  type="button"
                  className="button"
                  aria-label={`Correct: ${n.title}`}
                  onClick={() => onCorrect(n)}
                >
                  Correct
                </button>
                <button
                  type="button"
                  className="button quiet"
                  aria-label={`Withdraw: ${n.title}`}
                  onClick={() => setWithdrawing(n.noticeId)}
                >
                  Withdraw
                </button>
              </div>
            )}
            {withdrawing === n.noticeId && (
              <form className="row" onSubmit={withdraw}>
                <label>
                  Why it is withdrawn
                  <input
                    required
                    maxLength={LIMITS.reason}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button type="submit" className="button primary" disabled={busy}>
                  Sign the withdrawal
                </button>
                <button type="button" className="button" onClick={() => setWithdrawing('')}>
                  Cancel
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function App() {
  const [studio, setStudio] = useState<Studio | null>(null);
  const [correcting, setCorrecting] = useState<NoticeState | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** What has changed since it was last downloaded. */
  const [unsaved, setUnsaved] = useState({ feed: false, key: false });

  // Losing the key would mean readers reject every later file.
  useEffect(() => {
    if (!unsaved.feed && !unsaved.key) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const apply: Apply = async (work, done) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await work();
      if (!result.success) {
        setMessage({ ok: false, text: result.error });
        return false;
      }
      const isNew = studio === null;
      // A new key and an empty file exist nowhere else; opened files are already on disk.
      const made = isNew && result.data.feed.entries.length === 0;
      setStudio(result.data);
      setUnsaved((u) => ({ feed: !isNew || made, key: u.key || made }));
      setMessage({ ok: true, text: done });
      return true;
    } catch (error) {
      logError('publish.apply', 'could not sign', { error: errorText(error) });
      setMessage({ ok: false, text: 'This browser could not sign the file.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (which: 'feed' | 'calendar' | 'key') => {
    if (!studio) return;
    const file = (await studioFiles(studio))[which];
    download(file.name, file.text, file.type);
    if (which !== 'calendar') setUnsaved((u) => ({ ...u, [which]: false }));
  };

  return (
    <>
      <div className="toast" aria-live="polite">
        {message && (
          <p className={`banner ${message.ok ? 'good' : 'bad'}`}>
            <span>{message.text}</span>
            <button type="button" className="button quiet" onClick={() => setMessage(null)}>
              Dismiss
            </button>
          </p>
        )}
      </div>
      {!studio ? (
        <Start apply={apply} busy={busy} />
      ) : (
        <>
          <section className="card" aria-labelledby="files-title">
            <h2 id="files-title">Your files for {studio.feed.publisher.name}</h2>
            {unsaved.key && (
              <p className="banner warn">
                Download your signing key now and keep it private. Without it you can never update this file.
              </p>
            )}
            {unsaved.feed && !unsaved.key && (
              <p className="banner warn">You have changes that are not downloaded yet.</p>
            )}
            <div className="row">
              <button type="button" className="button" onClick={() => void save('key')}>
                Download signing key
              </button>
              <button type="button" className="button primary" onClick={() => void save('feed')}>
                Download errata.json
              </button>
              <button type="button" className="button primary" onClick={() => void save('calendar')}>
                Download errata.ics
              </button>
              <button
                type="button"
                className="button quiet"
                disabled={busy}
                onClick={() =>
                  void apply(() => renew(studio, new Date()), 'Signed again. Download the new file.')
                }
              >
                Renew for 180 days
              </button>
            </div>
            <p className="muted">
              Put errata.json and errata.ics at the top of your website and allow other sites to read them (
              <code>Access-Control-Allow-Origin: *</code>). Never upload the key file. Readers treat the file
              as current until {formatDate(studio.feed.validUntil)}.
            </p>
          </section>
          <section className="card" aria-labelledby="show-title">
            <h2 id="show-title">Show the notices on your website</h2>
            <p>
              Paste this into any page. It checks the signature in the reader’s browser and lists your
              notices, what changed and a calendar link. You can also download the script and serve it
              yourself.
            </p>
            <code className="address">{`<script type="module" src="${new URL('errata-notices.js', location.href).href}"></script>`}</code>
            <code className="address">{'<errata-notices src="/errata.json"></errata-notices>'}</code>
          </section>
          <div className="columns">
            <Editor
              // A fresh form for each notice corrected.
              key={correcting ? `${correcting.noticeId}@${correcting.version}` : 'new'}
              studio={studio}
              correcting={correcting}
              apply={apply}
              busy={busy}
              onDone={() => setCorrecting(null)}
            />
            <Notices studio={studio} apply={apply} busy={busy} onCorrect={setCorrecting} />
          </div>
        </>
      )}
    </>
  );
}

const root = document.querySelector('#studio');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
