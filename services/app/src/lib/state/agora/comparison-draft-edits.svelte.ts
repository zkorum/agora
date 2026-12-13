import { createContext, onDestroy } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type {
  ComparisonDraftChange,
  ComparisonDraftResolution,
} from "#lib/api/comparison-draft.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";

import type { PrioritizingDraftRequest } from "./prioritizing-draft-save.js";

export interface ComparisonDraftPatch {
  title?: string;
  descriptionHtml?: string;
  method?: NonNullable<ComparisonDraftChange["comparisonMethod"]>;
  statements?: ReturnType<
    typeof draftAuthoringContentSchema.parse
  >["statements"];
  allowParticipantStatements?: boolean;
}

export interface ComparisonDraftEdit {
  original: Extract<ComparisonDraftResolution, { kind: "draft" }>["draft"];
  patch: ComparisonDraftPatch;
}

export interface ComparisonDraftEditScope {
  userId: string;
  edits: SvelteMap<string, ComparisonDraftEdit>;
  requests: SvelteMap<string, PrioritizingDraftRequest>;
}

const [getComparisonDraftEdits, setComparisonDraftEdits] =
  createContext<() => ComparisonDraftEditScope | undefined>();

export { getComparisonDraftEdits };

export function provideComparisonDraftEdits(
  getUserId: () => string | undefined,
) {
  const scope = $derived.by(() => {
    const userId = getUserId();
    return userId
      ? {
          userId,
          edits: new SvelteMap<string, ComparisonDraftEdit>(),
          // Back/Forward can remount the editor while its write is in flight.
          requests: new SvelteMap<string, PrioritizingDraftRequest>(),
        }
      : undefined;
  });
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  setComparisonDraftEdits(() => (mounted ? scope : undefined));
}
