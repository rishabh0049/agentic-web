/** How a reader hears about a change without having to come back to this page. */
import { subscribeUrl } from '../../../src/shared/download.ts';

export function HearAboutChanges({ calendarUrl, deskUrl }: { calendarUrl: string; deskUrl: string }) {
  const siteBase = new URL('./', calendarUrl).href;
  return (
    <section className="card" aria-labelledby="hear-title">
      <h3 id="hear-title">Hear about changes without visiting</h3>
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
      <p className="muted">For a calendar on the web, add this address as a subscription by URL:</p>
      <code className="address">{calendarUrl}</code>
    </section>
  );
}
