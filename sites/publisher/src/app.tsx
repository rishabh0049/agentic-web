import { StrictMode, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { correctionsOf } from '../../../src/kit/corrections.ts';
import { formatDate } from '../../../src/kit/dates.ts';
import { service, store } from './instance.ts';
import { Notices } from './notices.tsx';
import type { PageState } from './page-store.ts';
import { RequestSection } from './request.tsx';

// site.js and site-actions.js import these from app.js, so the page has exactly one state.
export { config, organisation, service, siteBase, store } from './instance.ts';

/** The demo calendar, and the switch that moves it a week on. */
function DemoStrip({ state }: { state: PageState }) {
  return (
    <div className="wrap">
      <p>
        <strong>Demo organisation.</strong> Not a real service. Here, today is {formatDate(store.today())}.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={state.wanted === 'week-later'}
          onChange={(e) => void store.load(e.target.checked ? 'week-later' : 'now')}
        />
        Demo: show this page one week later
      </label>
    </div>
  );
}

/** A correction is the first thing a returning visitor should see. */
function Headline({ state }: { state: PageState }) {
  if (state.feed.status !== 'ready') return null;
  const [latest] = correctionsOf(state.feed.feed);
  if (!latest) return null;
  return (
    <div className="headline" data-testid="headline">
      <p>
        <strong>Changed on {formatDate(latest.issuedAt)}:</strong>{' '}
        {latest.after ?? `${latest.title} was withdrawn.`}
      </p>
      <a href="#notices">See what changed</a>
    </div>
  );
}

function Offers() {
  return (
    <ul className="offers">
      {service.offers?.map((offer) => (
        <li key={offer.title} className="card">
          <h2>{offer.title}</h2>
          <p>{offer.text}</p>
        </li>
      ))}
    </ul>
  );
}

function Live({ view: View }: { view: (props: { state: PageState }) => ReactNode }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return <View state={state} />;
}

const parts: [string, (props: { state: PageState }) => ReactNode][] = [
  ['#demo', DemoStrip],
  ['#headline', Headline],
  ['#offers', Offers],
  ['#request', RequestSection],
  ['#notices', Notices],
];

for (const [selector, view] of parts) {
  const root = document.querySelector(selector);
  if (!root) continue;
  createRoot(root).render(
    <StrictMode>
      <Live view={view} />
    </StrictMode>,
  );
}
