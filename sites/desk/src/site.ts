import { startAssistant } from '../../../src/shared/assistant.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import type { ConsentInfo } from '../../../src/shared/runtime-types.ts';
import { makeHooks } from './assistant-hooks.ts';
import { config, consent, desk } from './instance.ts';

function notify(message: string): void {
  const messages = document.querySelector('#ns-msgs');
  const note = document.createElement('div');
  note.className = 'ns-msg bot errata-blocked';
  note.textContent = message;
  messages?.append(note);
}

/** Put focus back in the chat when a dialog or card left it on the page body. */
function keepFocusInChat(): void {
  if (document.activeElement === document.body) document.querySelector<HTMLElement>('#ns-input')?.focus();
}

/** The runtime's consent card has no role or focus of its own, so give it both. */
function announceConsentCard(): void {
  const card = [...document.querySelectorAll('#ns-msgs .ns-consent')].at(-1);
  const title = card?.querySelector<HTMLElement>('.ns-consent-title');
  if (!card || !title) return;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', title.textContent);
  // A visitor typing elsewhere on the page keeps their focus and keystrokes.
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest('#agent-app')) return;
  title.tabIndex = -1;
  title.focus();
}

const engine = await startAssistant(
  'Ask me what your plan rests on, what changed, or ask an organisation a question.',
);

if (engine) {
  const runtimeReview = engine.onActionConfirm;
  const runtimeConsent = engine.onConsent;
  const runtimeRequest = engine.requestConsent.bind(engine);
  const hooks = makeHooks({
    desk,
    consent,
    config,
    ownOrigin: location.origin,
    notify,
    runtimeReview,
    runtimeConsent: async (info: ConsentInfo) => {
      // The card is added as soon as this is called.
      const answer = runtimeConsent(info);
      announceConsentCard();
      const decision = await answer;
      keepFocusInChat();
      return decision;
    },
    confirm: async (review) => {
      const answer = await openDialog({
        title: review.title,
        message: review.message,
        details: review.details,
        technical: review.technical,
        buttons: [
          { label: review.confirm, value: 'yes', primary: true },
          { label: 'Keep as it is', value: 'no' },
        ],
      });
      keepFocusInChat();
      return answer === 'yes';
    },
  });
  desk.onErase(() => {
    engine.consent.clear();
    engine.resetHistory();
  });
  engine.onActionConfirm = hooks.review;
  engine.onConsent = hooks.contact;
  engine.requestConsent = (info, composition) =>
    hooks.screen(info) ? runtimeRequest(info, composition) : Promise.resolve('decline');
}
