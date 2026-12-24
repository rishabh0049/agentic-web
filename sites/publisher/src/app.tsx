import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { formatDate } from '../../../src/kit/dates.ts';
import type { VerifiedFeed } from '../../../src/kit/feed.ts';
import { demoDay } from '../../../src/shared/demo-calendar.ts';
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { HearAboutChanges } from './hear-about-changes.tsx';
import { correctionsOf, readOwnFeed, type AsOf } from './publisher-data.ts';

/** Replaced with the real settings by the build. */
declare const __SITE_CONFIG__: SiteConfig;

type State =
  { status: 'loading' } | { status: 'ready'; feed: VerifiedFeed } | { status: 'error'; message: string };

function App() {
  const [asOf, setAsOf] = useState<AsOf>('now');
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let current = true;
    void readOwnFeed(
      new URL('./', document.baseURI).href,
      asOf,
      (url) => fetchJson(url),
      __SITE_CONFIG__.demoDate,
    ).then((result) => {
      // A slower, older request must not replace a newer one.
      if (!current) return;
      setState(
        result.success ? { status: 'ready', feed: result.data } : { status: 'error', message: result.error },
      );
    });
    return () => {
      current = false;
    };
  }, [asOf]);

  const toggle = (
    <label className="check">
      <input
        type="checkbox"
        checked={asOf === 'week-later'}
        onChange={(e) => setAsOf(e.target.checked ? 'week-later' : 'now')}
      />
      Demo: show this page one week later
    </label>
  );
  if (state.status === 'loading') return <p role="status">Verifying our notices…</p>;
  if (state.status === 'error') {
    return (
      <>
        <p role="alert" className="banner bad">
          Our notices could not be verified, so none are shown. {state.message}
        </p>
        {toggle}
      </>
    );
  }
  const { feed } = state;
  const corrections = correctionsOf(feed);
  return (
    <>
      <p className="banner good" data-testid="verified">
        Signature verified in your browser.
      </p>
      {feed.stale && (
        <p className="banner warn">These notices were not refreshed in the time promised. Confirm with us.</p>
      )}
      <p className="muted">
        This organisation is fictional and follows a demo calendar: today is{' '}
        {formatDate(demoDay(__SITE_CONFIG__.demoDate, asOf))}.
      </p>
      <section aria-labelledby="notices-title">
        <h2 id="notices-title">Current notices</h2>
        <ul className="stack">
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
      </section>
      <section className="card" aria-labelledby="log-title">
        <h2 id="log-title">Corrections log</h2>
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
        {toggle}
      </section>
      <HearAboutChanges
        calendarUrl={
          new URL(asOf === 'week-later' ? 'errata.week-later.ics' : 'errata.ics', document.baseURI).href
        }
        deskUrl={__SITE_CONFIG__.deskUrl}
      />
      <section className="card" aria-labelledby="proof-title">
        <h2 id="proof-title">Check it yourself</h2>
        <p>
          Read the raw <a href="errata.json">errata.json</a>. Entries are only ever added, and each is signed.
        </p>
        <dl className="facts mono">
          <dt>Signing key</dt>
          <dd>{feed.keyFingerprint}</dd>
          <dt>Fresh until</dt>
          <dd>{formatDate(feed.validUntil)}</dd>
        </dl>
      </section>
    </>
  );
}

const root = document.querySelector('#app');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
