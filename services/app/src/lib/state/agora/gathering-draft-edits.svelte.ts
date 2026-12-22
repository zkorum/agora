import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type {
  GatheringDraftChange,
  GatheringDraftResolution,
} from "#lib/api/gathering-draft.js";
import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";

import type { DraftSaveAttempt } from "./draft-save.js";

export type GatheringDraftSnapshot = Pick<
  Extract<GatheringDraftResolution, { kind: "draft" }>,
  "draft" | "amendmentSource"
>;

export interface GatheringDraftPatch {
  title?: string;
  descriptionHtml?: string;
  closeSourceOnPublish?: boolean;
  responseFormat?: GatheringResponseFormat;
  preModerationEnabledOverride?: boolean | null;
  allowNewResponses?: boolean;
}

interface GatheringDraftEdit {
  original: GatheringDraftSnapshot;
  patch: GatheringDraftPatch;
}
export type GatheringVisibilityChange =
  | {
      responseVisibility: NonNullable<
        GatheringDraftChange["responseVisibility"]
      >;
      communityResultsVisibility?: never;
    }
  | {
      communityResultsVisibility: NonNullable<
        GatheringDraftChange["communityResultsVisibility"]
      >;
      responseVisibility?: never;
    };
export interface GatheringVisibilityEdit {
  original: GatheringDraftSnapshot;
  change: GatheringVisibilityChange;
}

function createScope(userId: string | undefined) {
  return {
    userId,
    edits: new SvelteMap<string, GatheringDraftEdit>(),
    visibility: new SvelteMap<string, GatheringVisibilityEdit>(),
    attempts: new SvelteMap<string, DraftSaveAttempt>(),
  };
}

const [getGatheringDraftEdits, setGatheringDraftEdits] =
  createContext<() => ReturnType<typeof createScope>>();

export { getGatheringDraftEdits };

export function provideGatheringDraftEdits(
  getUserId: () => string | undefined,
) {
  const scope = $derived(createScope(getUserId()));
  setGatheringDraftEdits(() => scope);
}
