/** Boot the official runtime inside the page's assistant section. */
import { askForKey, setupPanel } from './assistant-panel.ts';
import { showWhereLinksGo } from './link-hosts.ts';
import { errorText, logError } from './logger.ts';
import type { Engine } from './runtime-types.ts';

/** One click asks a common question. Without a key, it leads to where the key goes. */
function offerSuggestions(needsKey: boolean): void {
  const box = document.querySelector<HTMLElement>('#suggestions');
  if (!box) return;
  box.addEventListener('click', (event) => {
    const chip = (event.target as Element).closest('button');
    if (!chip) return;
    if (needsKey) {
      askForKey();
      return;
    }
    const input = document.querySelector<HTMLInputElement>('#ns-input');
    if (!input) return;
    input.value = chip.dataset.say ?? chip.textContent;
    // While a turn runs, sending would steer it: leave that to the visitor.
    if (document.querySelector('.ns-inputbar[data-turn-active="true"]')) input.focus();
    else document.querySelector<HTMLButtonElement>('#ns-send')?.click();
  });
  box.hidden = false;
}

export async function startAssistant(greeting: string): Promise<Engine | null> {
  const status = document.querySelector('#assistant-status');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  setupPanel();
  const siteBase = new URL('./', document.baseURI).href;
  try {
    // Loaded here so that a missing or broken runtime is reported and the page still works.
    const runtimeUrl = new URL('runtime/index.js', siteBase).href;
    const runtime = (await import(runtimeUrl)) as {
      boot: (root: string, options: object) => Promise<{ engine: Engine }>;
    };
    const { engine } = await runtime.boot('#agent-app', {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', siteBase).href,
    });
    const messages = document.querySelector('#ns-msgs');
    if (messages) showWhereLinksGo(messages);
    const needsKey =
      !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === 'demo');
    document.querySelector('#agent-app')?.classList.toggle('needs-key', needsKey);
    offerSuggestions(needsKey);
    const connect = document.querySelector<HTMLElement>('#assistant-connect');
    if (connect) connect.hidden = !needsKey;
    say(needsKey ? 'To chat, add your AI provider key. Everything else on this page works without one.' : '');
    const first = document.querySelector('#ns-msgs .ns-msg.bot');
    // The settings below already explain how to add a key.
    if (first) first.textContent = needsKey ? 'Connect an AI provider, then ask me anything here.' : greeting;
    return engine;
  } catch (error) {
    say('The assistant could not load. The rest of the page still works.');
    logError('startAssistant', 'runtime failed to boot', { error: errorText(error) });
    return null;
  }
}
