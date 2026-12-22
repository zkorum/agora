import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { MappingDraftEdit } from "./mapping-draft-setup.js";

const [getMappingDraftEdits, setMappingDraftEdits] =
  createContext<() => SvelteMap<string, MappingDraftEdit>>();

export { getMappingDraftEdits };

export function provideMappingDraftEdits(getUserId: () => string | undefined) {
  const scope = $derived.by(() => ({
    userId: getUserId(),
    edits: new SvelteMap<string, MappingDraftEdit>(),
  }));
  setMappingDraftEdits(() => scope.edits);
}
