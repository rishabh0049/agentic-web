/**
 * <errata-notices src="/errata.json"></errata-notices>
 *
 * Shows a publisher's notices and corrections on any web page, after checking the signature
 * in the reader's browser. Nothing is shown that does not verify. Text is only ever set as
 * text and styles are adopted, so it works under a strict Content-Security-Policy.
 */
import { correctionsOf } from '../../src/kit/corrections.ts';
import { formatDate } from '../../src/kit/dates.ts';
import { verifyFeed, type VerifiedFeed } from '../../src/kit/feed.ts';
import { subscribeUrl } from '../../src/shared/download.ts';
import { fetchJson } from '../../src/shared/safe-fetch.ts';

// Colours and fonts come from the page around it.
const STYLES = `
  :host { display: block; line-height: 1.5; overflow-wrap: anywhere; }
  h2 { font-size: 1.25em; margin: 0 0 0.5em; }
  h3 { font-size: 1em; margin: 1.25em 0 0.25em; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-top: 1px solid rgb(127 127 127 / 35%); padding: 0.75em 0; }
  p { margin: 0.25em 0; }
  .small { font-size: 0.875em; opacity: 0.85; }
  .warning { border: 1px solid currentcolor; border-radius: 8px; padding: 0.5em 0.75em; }
  a { color: inherit; }
`;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function list(items: HTMLElement[][]): HTMLUListElement {
  const ul = element('ul');
  for (const parts of items) {
    const li = element('li');
    li.append(...parts);
    ul.append(li);
  }
  return ul;
}

function content(feed: VerifiedFeed, feedUrl: URL): HTMLElement[] {
  const nodes: HTMLElement[] = [element('h2', `Notices from ${feed.publisher.name}`)];
  if (feed.stale) {
    nodes.push(element('p', 'This file is past its date. Check with us before relying on it.', 'warning'));
  }
  const current = feed.notices.filter((n) => !n.retracted);
  nodes.push(
    current.length === 0
      ? element('p', 'There are no current notices.')
      : list(current.map((n) => [element('p', n.title, 'small'), element('p', n.statement)])),
  );
  const changes = correctionsOf(feed);
  if (changes.length > 0) {
    nodes.push(
      element('h3', 'What has changed'),
      list(
        changes.map((c) => [
          element('p', `${formatDate(c.issuedAt)}: ${c.title}`, 'small'),
          element('p', `We said: ${c.before}`),
          element('p', c.after === null ? 'This is withdrawn.' : `It is now: ${c.after}`),
          element('p', `Why: ${c.reason}`, 'small'),
        ]),
      ),
    );
  }
  const subscribe = element('a', 'Get changes in your calendar');
  subscribe.href = subscribeUrl(new URL('errata.ics', feedUrl).href);
  const footer = element('p');
  footer.append(subscribe);
  nodes.push(footer, element('p', 'Signature checked in your browser.', 'small'));
  return nodes;
}

class ErrataNotices extends HTMLElement {
  async connectedCallback(): Promise<void> {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    const styles = new CSSStyleSheet();
    styles.replaceSync(STYLES);
    root.adoptedStyleSheets = [styles];
    const status = element('p', 'Checking the notices…');
    status.setAttribute('role', 'status');
    root.append(status);

    const refuse = (why: string) => {
      status.textContent = `The notices could not be verified, so none are shown. ${why}`;
    };
    // Browsers offer signature checking only to secure pages. Without this test an
    // unchecked file would be reported as forged.
    if (!window.isSecureContext) {
      refuse('This page must be served over https.');
      return;
    }
    try {
      const url = new URL(this.getAttribute('src') ?? '/errata.json', document.baseURI);
      const fetched = await fetchJson(url.href);
      const feed = fetched.success ? await verifyFeed(fetched.data) : fetched;
      if (feed.success) root.replaceChildren(...content(feed.data, url));
      else refuse(feed.error);
    } catch {
      refuse('Something went wrong.');
    }
  }
}

if (!customElements.get('errata-notices')) customElements.define('errata-notices', ErrataNotices);
