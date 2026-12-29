// The module agent-manifest.json names in actions.module. The runtime calls registerActions.
import { siteActions } from "./actions.ts";
import type { ActionDefinition } from "./actions.ts";
import { desk } from "./desk.ts";

export function registerActions(actions: { register(definition: ActionDefinition): void }): void {
  for (const action of siteActions(desk)) actions.register(action);
}
