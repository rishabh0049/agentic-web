/** How a reader hears about a change without having to come back to this page. */
import { subscribeUrl } from '../../../src/shared/download.ts';

export function HearAboutChanges({ calendarUrl, deskUrl }: { calendarUrl: string; deskUrl: string }) {
  const siteBase = new URL('./', calendarUrl).href;
  return (
    <section className="card" aria-labelledby="hear-title">
      <h2 id="hear-title">Hear about changes without visiting</h2>
      <p>
        Subscribe once and your calendar app looks for new and changed notices by itself, often within a day.
      </p>
      <div className="row">
        <a className="button primary" href={subscribeUrl(calendarUrl)}>
          Subscribe in your calendar
        </a>
        <a className="button" href={`${deskUrl}#follow=${encodeURIComponent(siteBase)}`}>
          Keep an eye on this in Errata
        </a>
      </div>
      <p className="muted">For Google Calendar, add this address under “From URL”:</p>
      <code className="address">{calendarUrl}</code>
    </section>
  );
}
