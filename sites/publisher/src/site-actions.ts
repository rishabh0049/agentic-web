/** Loaded by the runtime through the manifest's actions.module. */
import type { ActionRegistry } from '../../../src/shared/runtime-types.ts';
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { publisherActions } from './publisher-data.ts';

/** Replaced with the real settings by the build. */
declare const __SITE_CONFIG__: SiteConfig;

export function registerActions(registry: ActionRegistry): void {
  const siteBase = new URL('./', document.baseURI).href;
  for (const action of publisherActions(siteBase, (url) => fetchJson(url), false, __SITE_CONFIG__.demoDate))
    registry.register(action);
}
