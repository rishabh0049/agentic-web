/** The ways to hear about a change without having to remember to come back. */
import { localDate } from '../../../src/kit/dates.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { download, subscribeUrl } from '../../../src/shared/download.ts';
import type { CareDesk, PublisherRef } from './care-desk.ts';
import type { CareRecord } from './care-store.ts';
import { config } from './instance.ts';
import { planCalendar } from './reminders.ts';
import type { Notice } from './use-run.ts';

interface Props {
  desk: CareDesk;
  record: CareRecord;
  setNotice: (notice: Notice) => void;
}

export function StayInformed({ desk, record, setNotice }: Props) {
  const watching = record.watch.length > 0;
  if (record.steps.length === 0 && !watching) return null;
  const involved = desk.involved();
  const missing = watching ? involved.filter((p) => !record.watch.includes(p.origin)) : [];

  const calendarOf = (p: PublisherRef) => {
    const file = p.builtIn && record.phase === 'week-later' ? 'errata.week-later.ics' : 'errata.ics';
    return `${p.base}${file}`;
  };

  const remind = () => {
    const now = new Date();
    const calendar = planCalendar(record, {
      today: localDate(now),
      todayFor: (key) => desk.calendarFor(key).today,
      stamp: now.toISOString(),
      deskUrl: config.deskUrl,
    });
    if (!calendar) {
      setNotice({ kind: 'error', text: 'Every date in your plan has passed.' });
      return;
    }
    download('errata-reminders.ics', calendar, 'text/calendar');
    setNotice({ kind: 'ok', text: 'Reminders saved. Open the file to add them to your calendar.' });
  };

  const turnOn = async () => {
    const answer = await openDialog({
      title: 'Check automatically?',
      message:
        'Each time you open this page, and every half hour while it stays open, Errata will read the public notice files of these organisations. Nothing about you is sent. You can turn this off at any time.',
      details: involved.map((p) => [p.name, p.origin]),
      buttons: [
        { label: 'Turn on', value: 'yes', primary: true },
        { label: 'Not now', value: 'no' },
      ],
    });
    if (answer === 'yes') desk.setWatch(involved.map((p) => p.origin));
  };

  return (
    <section className="card informed" aria-labelledby="informed-title">
      <h2 id="informed-title">Don’t rely on remembering</h2>
      <p className="muted">Errata cannot message you while this page is closed. Your calendar can.</p>

      <h3>Reminders for your dates</h3>
      <p className="muted">
        One before each date, and a weekly one to check. The file holds your step titles.
      </p>
      <button type="button" className="button primary" onClick={remind}>
        Add to my calendar
      </button>

      <h3>Changes sent to your calendar</h3>
      <p className="muted">
        Subscribe once. Your calendar app then looks for changes by itself, often within a day, without this
        page. A followed site must publish a calendar for its link to work.
      </p>
      <ul className="links">
        {involved.map((p) => (
          <li key={p.key}>
            <a href={subscribeUrl(calendarOf(p))}>Subscribe to {p.name}</a>
          </li>
        ))}
      </ul>
      <details>
        <summary>Using Google Calendar?</summary>
        <p className="muted">Choose “Other calendars”, then “From URL”, and paste an address:</p>
        {involved.map((p) => (
          <code key={p.key} className="address">
            {calendarOf(p)}
          </code>
        ))}
      </details>

      <h3>When you open this page</h3>
      <label className="check">
        <input
          type="checkbox"
          checked={watching}
          onChange={(e) => (e.target.checked ? void turnOn() : desk.setWatch([]))}
        />
        Check for me automatically
      </label>
      {missing.map((p) => (
        <p key={p.key} className="notice-row">
          <span className="muted">{p.name} is not checked automatically yet.</span>
          <button
            type="button"
            className="button"
            aria-label={`Include ${p.name}`}
            onClick={() => desk.setWatch([...record.watch, p.origin])}
          >
            Include
          </button>
        </p>
      ))}
    </section>
  );
}
