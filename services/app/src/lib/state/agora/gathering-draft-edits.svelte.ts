import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type {
  GatheringDraftChange,
  GatheringDraftResolution,
} from "#lib/api/gathering-draft.js";
import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";

export type GatheringDraftSnapshot = Pick<
  Extract<GatheringDraftResolution, { kind: "draft" }>,
  "draft" | "amendmentSource"
>;

export interface GatheringDraftPatch {
  title?: string;
  descriptionHtml?: string;
  closeSourceOnPublish?: boolean;
  // Field identities and seed answers must be saved together.
  content?: ReturnType<typeof draftAuthoringContentSchema.parse>;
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

export interface GatheringDraftAttempt {
  readonly saveId: string;
  readonly expectedRevision: number;
}

function createScope(userId: string | undefined) {
  return {
    userId,
    edits: new SvelteMap<string, GatheringDraftEdit>(),
    visibility: new SvelteMap<string, GatheringVisibilityEdit>(),
    attempts: new SvelteMap<string, GatheringDraftAttempt>(),
  };
}

export const [getGatheringDraftEdits, setGatheringDraftEdits] =
  createContext<() => ReturnType<typeof createScope>>();

export function provideGatheringDraftEdits(
  getUserId: () => string | undefined,
) {
  const scope = $derived(createScope(getUserId()));
  setGatheringDraftEdits(() => scope);
}
