/** Loaded in the hidden bridge frame when another agent site asks this organisation. */
import type { ActionRegistry } from '../../../src/shared/runtime-types.ts';
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { publisherActions } from './publisher-data.ts';

/** Replaced with the real settings by the build. */
declare const __SITE_CONFIG__: SiteConfig;

export function registerActions(registry: ActionRegistry): void {
  // This module is served from <site>/bridge/.
  const siteBase = new URL('../', import.meta.url).href;
  for (const action of publisherActions(siteBase, (url) => fetchJson(url), true, __SITE_CONFIG__.demoDate))
    registry.register(action);
}
