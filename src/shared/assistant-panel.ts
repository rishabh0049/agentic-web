/**
 * The assistant's panel: beside the page on a wide screen, a sheet over it on a narrow
 * one. Its two views, the chat and the AI settings, are both one press away.
 */
const KEY = 'errata:assistant';
/** The same widths as the stylesheet: docked from the first, full screen below the second. */
const DOCKED = '(min-width: 1200px)';
const SHEET = '(max-width: 719px)';

export type View = 'chat' | 'settings';

const root = document.documentElement;
const panel = () => document.querySelector<HTMLElement>('#assistant');

function store(value: string): void {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const isOpen = () =>
  root.dataset.assistant ? root.dataset.assistant === 'open' : window.matchMedia(DOCKED).matches;

/** A full-screen sheet hides the page, so the keyboard must not reach behind it. */
function guardPage(): void {
  const covered = isOpen() && window.matchMedia(SHEET).matches;
  for (const part of document.querySelectorAll<HTMLElement>('body > header, body > main, body > footer')) {
    part.inert = covered;
  }
}

function setOpen(open: boolean): void {
  root.dataset.assistant = open ? 'open' : 'closed';
  guardPage();
}

export function showView(view: View): void {
  const box = panel();
  if (!box) return;
  box.dataset.view = view;
  for (const tab of box.querySelectorAll<HTMLButtonElement>('.assistant-tabs button')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
  }
  const settings = box.querySelector<HTMLDetailsElement>('[data-ns-slot="settings"] details');
  if (view === 'settings' && settings) settings.open = true;
}

/** Show the field where the key goes. */
export function askForKey(): void {
  showView('settings');
  document.querySelector<HTMLInputElement>('#ns-key')?.focus();
}

export function setupPanel(): void {
  const box = panel();
  if (!box) return;
  const launcher = document.querySelector<HTMLButtonElement>('#assistant-open');
  const open = () => {
    setOpen(true);
    store('open');
    box.querySelector<HTMLButtonElement>('#assistant-close')?.focus();
  };
  const close = () => {
    setOpen(false);
    store('closed');
    launcher?.focus();
  };

  // Only a wide screen reopens or stays closed by itself: elsewhere the panel covers the page.
  if (stored() === 'closed') root.dataset.assistant = 'closed';
  else if (stored() === 'open' && window.matchMedia(DOCKED).matches) root.dataset.assistant = 'open';
  launcher?.addEventListener('click', open);
  for (const other of document.querySelectorAll<HTMLButtonElement>('[data-open-assistant]')) {
    other.addEventListener('click', open);
  }
  box.querySelector('#assistant-close')?.addEventListener('click', close);
  box.querySelector('#assistant-connect')?.addEventListener('click', askForKey);
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !window.matchMedia(DOCKED).matches) close();
  });
  for (const tab of box.querySelectorAll<HTMLButtonElement>('.assistant-tabs button')) {
    tab.addEventListener('click', () => {
      showView(tab.dataset.view === 'settings' ? 'settings' : 'chat');
    });
  }
  window.matchMedia(SHEET).addEventListener('change', guardPage);
}
