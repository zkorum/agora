import { createContext } from "svelte";

import type { GatheringDraft } from "#lib/api/gathering-participant-read.js";

/** Owned by the browser session, above the keyed route and workspace layout. */
export const [getGatheringDrafts, provideGatheringDrafts] = createContext<{
  readonly current: Map<string, GatheringDraft>;
}>();

export function createGatheringDrafts({
  guest,
  destination,
}: {
  guest?: ReadonlyMap<string, GatheringDraft>;
  destination?: ReadonlyMap<string, GatheringDraft>;
} = {}) {
  const drafts = new Map(destination);
  for (const [slug, draft] of guest ?? []) {
    // Recovery belongs to the identity that sent the write.
    if (draft.values && !draft.uncertain && !drafts.has(slug))
      drafts.set(slug, draft);
  }
  return drafts;
}
