/** The one page state of this site. The page, the runtime hooks and the actions share it. */
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { PageStore } from './page-store.ts';
import { readOwnFeed } from './publisher-data.ts';
import { SERVICES } from './services.ts';

/** Replaced with the real settings by the build. */
declare const __SITE_CONFIG__: SiteConfig;
export const config: SiteConfig = __SITE_CONFIG__;

/** Each page names its organisation on the root element. */
const found = config.publishers.find((p) => p.key === document.documentElement.dataset.publisher);
if (!found) throw new Error('[publisher] This page names no organisation.');
export const organisation = found;
export const service = SERVICES[organisation.key];

export const siteBase = new URL('./', document.baseURI).href;
export const store = new PageStore(
  service,
  (phase) => readOwnFeed(siteBase, phase, (url) => fetchJson(url), config.demoDate),
  config.demoDate,
);
void store.load();
