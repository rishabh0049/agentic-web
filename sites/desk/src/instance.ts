/** The one desk of this page. The UI, the runtime hooks and the agent actions share it. */
import { ConsentGate, type ConsentAnswer, type ContactTarget } from '../../../src/shared/consent.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { CareDesk } from './care-desk.ts';
import { browserStorage, RecordStore, STORAGE_KEY } from './care-store.ts';

/** Replaced with the real settings by the build. */
declare const __SITE_CONFIG__: SiteConfig;
export const config: SiteConfig = __SITE_CONFIG__;

async function askToContact(targets: ContactTarget[], purpose: string): Promise<ConsentAnswer> {
  const answer = await openDialog({
    title:
      targets.length === 1
        ? `Contact ${targets[0]?.name ?? 'this site'}?`
        : `Contact ${targets.length} organisations?`,
    message: `Errata wants to ${purpose}. Nothing about you or your plan is sent.`,
    details: targets.map((t) => [t.name, t.origin]),
    buttons: [
      { label: 'Allow once', value: 'once', primary: true },
      { label: 'Allow for this visit', value: 'session' },
      { label: "Don't allow", value: 'deny' },
    ],
  });
  return answer === 'once' || answer === 'session' ? answer : 'deny';
}

export const consent = new ConsentGate(askToContact, location.origin);
export const desk = new CareDesk({
  config,
  consent,
  fetchJson: (url) => fetchJson(url),
  store: new RecordStore(browserStorage()),
});

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) desk.reload();
});
