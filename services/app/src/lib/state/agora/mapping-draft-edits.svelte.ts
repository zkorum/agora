import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { MappingDraftEdit } from "./mapping-draft-setup.js";

// Scoped to the mounted account workspace. Navigation can restore typing;
// neither the query cache nor browser storage receives the unsent document.
export const [getMappingDraftEdits, setMappingDraftEdits] =
  createContext<() => SvelteMap<string, MappingDraftEdit>>();
export function provideMappingDraftEdits(getUserId: () => string | undefined) {
  const scope = $derived.by(() => ({
    userId: getUserId(),
    edits: new SvelteMap<string, MappingDraftEdit>(),
  }));
  setMappingDraftEdits(() => scope.edits);
}
