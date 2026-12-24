/**
 * A model can be talked into writing a link whose words say one thing and whose address
 * says another, with data in the address. Every link to another site in the chat therefore
 * shows the host it really leads to.
 */
export function showWhereLinksGo(container: Element): void {
  const label = () => {
    for (const link of container.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-host-shown])')) {
      link.dataset.hostShown = '';
      const url = new URL(link.href, document.baseURI);
      if (url.origin !== location.origin && url.host) link.append(` (${url.host})`);
    }
  };
  new MutationObserver(label).observe(container, { childList: true, subtree: true });
  label();
}
