/** The signed notices, what was corrected, and how to hear about the next correction. */
import { formatDate } from '../../../src/kit/dates.ts';
import { correctionsOf } from '../../../src/kit/corrections.ts';
import { config, siteBase } from './instance.ts';
import { HearAboutChanges } from './hear-about-changes.tsx';
import type { PageState } from './page-store.ts';

export function Notices({ state }: { state: PageState }) {
  const title = <h2 id="notices-title">Notices and corrections</h2>;
  if (state.feed.status === 'loading') {
    return (
      <>
        {title}
        <p role="status">Verifying our notices…</p>
      </>
    );
  }
  if (state.feed.status === 'error') {
    return (
      <>
        {title}
        <p role="alert" className="banner bad">
          Our notices could not be verified, so none are shown. {state.feed.message}
        </p>
      </>
    );
  }
  const { feed } = state.feed;
  const corrections = correctionsOf(feed);
  const calendar = state.phase === 'week-later' ? 'errata.week-later.ics' : 'errata.ics';
  return (
    <>
      {title}
      <p className="verified" data-testid="verified">
        Signature verified in your browser.
      </p>
      {feed.stale && (
        <p className="banner warn">These notices were not refreshed in the time promised. Confirm with us.</p>
      )}
      <ul className="stack tiles">
        {feed.notices.map((n) => (
          <li key={n.noticeId} className="card" data-testid="notice">
            <h3>{n.title}</h3>
            <p>{n.retracted ? 'Withdrawn. Please do not rely on the earlier text.' : n.statement}</p>
            <p className="muted">
              Version {n.version}, {formatDate(n.issuedAt)}
            </p>
          </li>
        ))}
      </ul>
      <section className="card log" aria-labelledby="log-title">
        <h3 id="log-title">Corrections log</h3>
        {corrections.length === 0 ? (
          <p>Nothing has been corrected.</p>
        ) : (
          <ul className="stack">
            {corrections.map((c) => (
              <li key={`${c.noticeId}-${c.issuedAt}`} data-testid="correction">
                <strong>{c.title}</strong>, {formatDate(c.issuedAt)}
                <div className="change">
                  <div>
                    <span className="label">Was</span>
                    <p>
                      <s>{c.before}</s>
                    </p>
                  </div>
                  <div className="now">
                    <span className="label">Now</span>
                    <p>{c.after ?? 'Withdrawn.'}</p>
                  </div>
                </div>
                <span className="muted">Why: {c.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="pair">
        <HearAboutChanges calendarUrl={new URL(calendar, siteBase).href} deskUrl={config.deskUrl} />
        <section className="card" aria-labelledby="proof-title">
          <h3 id="proof-title">Check it yourself</h3>
          <p>
            Read the raw <a href="errata.json">errata.json</a>. Entries are only ever added, and each is
            signed.
          </p>
          <dl className="facts mono">
            <dt>Signing key</dt>
            <dd>{feed.keyFingerprint}</dd>
            <dt>Fresh until</dt>
            <dd>{formatDate(feed.validUntil)}</dd>
          </dl>
        </section>
      </div>
    </>
  );
}
