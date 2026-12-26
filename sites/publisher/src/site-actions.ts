/** Loaded by the runtime through the manifest's actions.module. */
import type { ActionRegistry } from '../../../src/shared/runtime-types.ts';
import { fetchJson } from '../../../src/shared/safe-fetch.ts';
import { config, organisation, siteBase, store } from './instance.ts';
import { pageActions } from './page-actions.ts';
import { publisherActions } from './publisher-data.ts';

export function registerActions(registry: ActionRegistry): void {
  const actions = [
    ...pageActions(store, organisation.name),
    ...publisherActions(siteBase, (url) => fetchJson(url), false, config.demoDate),
  ];
  for (const action of actions) registry.register(action);
}
