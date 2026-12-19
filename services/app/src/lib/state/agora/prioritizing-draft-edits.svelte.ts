import { createContext, onDestroy } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { PrioritizingDraft } from "#lib/api/prioritizing-draft.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";

import type { PrioritizingDraftRequest } from "./draft-save.js";

export interface PrioritizingDraftPatch {
  title?: string;
  descriptionHtml?: string;
  method?: PrioritizationMethod;
  statements?: ReturnType<
    typeof draftAuthoringContentSchema.parse
  >["statements"];
  allowParticipantStatements?: boolean;
  allowOpposition?: boolean;
  communityResultsVisibility?: PrioritizingDraft["draft"]["change"]["communityResultsVisibility"];
}

export interface PrioritizingDraftEdit {
  original: PrioritizingDraft["draft"];
  patch: PrioritizingDraftPatch;
}

export interface PrioritizingDraftEditScope {
  userId: string;
  edits: SvelteMap<string, PrioritizingDraftEdit>;
  requests: SvelteMap<string, PrioritizingDraftRequest>;
}

const [getPrioritizingDraftEdits, setPrioritizingDraftEdits] =
  createContext<() => PrioritizingDraftEditScope | undefined>();

export { getPrioritizingDraftEdits };

export function providePrioritizingDraftEdits(
  getUserId: () => string | undefined,
) {
  const scope = $derived.by(() => {
    const userId = getUserId();
    return userId
      ? {
          userId,
          edits: new SvelteMap<string, PrioritizingDraftEdit>(),
          // Back/Forward can remount the editor while its write is in flight.
          requests: new SvelteMap<string, PrioritizingDraftRequest>(),
        }
      : undefined;
  });
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  setPrioritizingDraftEdits(() => (mounted ? scope : undefined));
}
