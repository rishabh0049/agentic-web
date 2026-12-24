/** Loaded by the runtime through the manifest's actions.module. */
import type { ActionRegistry } from '../../../src/shared/runtime-types.ts';
import { registerDeskActions } from './actions.ts';
import { config, desk } from './instance.ts';

export function registerActions(registry: ActionRegistry): void {
  registerDeskActions(registry, desk, config);
}
