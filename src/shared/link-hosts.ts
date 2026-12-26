export function linkDestination(url: URL, ownOrigin: string): string | null {
  if (url.origin === ownOrigin) return null;
  if (url.host) return url.host;
  // A mail or call link has no host: its path is the address, and a query can carry a message.
  if (url.protocol === 'mailto:' || url.protocol === 'tel:')
    return `${url.pathname}${url.search ? ', with a prepared message' : ''}`;
  return url.protocol;
}

/**
 * A model can be talked into writing a link whose words say one thing and whose address
 * says another, with data in the address. Every link to another site in the chat therefore
 * shows where it really leads.
 */
export function showWhereLinksGo(container: Element): void {
  const label = () => {
    for (const link of container.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-host-shown])')) {
      link.dataset.hostShown = '';
      const url = new URL(link.href, document.baseURI);
      const destination = linkDestination(url, location.origin);
      if (destination) link.append(` (${destination})`);
    }
  };
  new MutationObserver(label).observe(container, { childList: true, subtree: true });
  label();
}
