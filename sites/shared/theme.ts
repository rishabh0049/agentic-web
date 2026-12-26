/**
 * The light and dark switch. It is loaded before the page is painted, so that a chosen
 * theme never flashes the other one first.
 */
const KEY = 'errata:theme';
const root = document.documentElement;

function remembered(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const saved = remembered();
if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;

/** Until the visitor chooses, the device decides. */
const isDark = () =>
  root.dataset.theme
    ? root.dataset.theme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;

/** A chosen theme also colours the browser's own bar. The device's own choice needs no help. */
function paintBar(): void {
  if (!root.dataset.theme) return;
  // Each site has its own colours, so the page is asked rather than told.
  const colour = getComputedStyle(document.body).backgroundColor;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute('content', colour);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  paintBar();
  const button = document.querySelector<HTMLButtonElement>('#theme-toggle');
  if (!button) return;
  const label = () => {
    button.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme');
  };
  label();
  button.hidden = false;
  button.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage is blocked: the choice lasts until the page is closed.
    }
    label();
    paintBar();
  });
});
