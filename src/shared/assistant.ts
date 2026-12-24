/** Boot the official runtime inside the page's assistant section. */
import { showWhereLinksGo } from './link-hosts.ts';
import { errorText, logError } from './logger.ts';
import type { Engine } from './runtime-types.ts';

export async function startAssistant(greeting: string): Promise<Engine | null> {
  const status = document.querySelector('#assistant-status');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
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
    say(
      needsKey
        ? 'To chat, add your AI provider key below. Everything else on this page works without one.'
        : 'Assistant ready.',
    );
    if (!needsKey) {
      const first = document.querySelector('#ns-msgs .ns-msg.bot');
      if (first) first.textContent = greeting;
    }
    return engine;
  } catch (error) {
    say('The assistant could not load. The rest of the page still works.');
    logError('startAssistant', 'runtime failed to boot', { error: errorText(error) });
    return null;
  }
}
