import type { MappingDraftResolution } from "#lib/api/mapping-draft-publication.js";
import {
  type MappingDraftChanges,
  reviewMappingDraft,
} from "$logic/agora/draft-edit-review.js";

export type MappingDraft = Extract<
  MappingDraftResolution,
  { kind: "draft" }
>["draft"];
export type MappingDraftEdit =
  | ({
      original: MappingDraft;
      changes: MappingDraftChanges;
    } & (
      | { state: "editing" }
      | { state: "unconfirmed" | "refreshing"; saveId: string }
    ))
  | { state: "refused"; text: string };

// Keep the opening document until review. Never interpret a vanished seed
// in a background refresh as a new insertion.
export function mappingDraftWithChanges({
  original,
  changes,
}: {
  original: MappingDraft;
  changes: MappingDraftChanges;
}): MappingDraft {
  const seeds = new Map(
    original.seedOpinions.map((seed) => [seed.draftSeedSlugId, seed]),
  );
  for (const change of changes.seeds ?? []) {
    const { draftSeedSlugId } = change;
    if (change.kind === "removeSeedOpinion") seeds.delete(draftSeedSlugId);
    else
      seeds.set(draftSeedSlugId, { draftSeedSlugId, content: change.content });
  }
  return {
    ...original,
    votingPresentation:
      changes.votingPresentation ?? original.votingPresentation,
    allowParticipantStatements:
      changes.allowParticipantStatements ?? original.allowParticipantStatements,
    aiLabelingEnabled: changes.aiLabelingEnabled ?? original.aiLabelingEnabled,
    preferredOpinionGroupCount:
      changes.preferredOpinionGroupCount === undefined
        ? original.preferredOpinionGroupCount
        : changes.preferredOpinionGroupCount,
    communityResultsVisibility:
      changes.communityResultsVisibility ?? original.communityResultsVisibility,
    conversationTitle: changes.conversationTitle ?? original.conversationTitle,
    conversationBody:
      changes.conversationBody === undefined
        ? original.conversationBody
        : (changes.conversationBody ?? undefined),
    seedOpinions: [...seeds.values()],
  };
}

export function stageMappingDraft({
  original,
  changes,
  patch,
}: {
  original: MappingDraft;
  changes: MappingDraftChanges | undefined;
  patch: MappingDraftChanges;
}): MappingDraftEdit | undefined {
  const seeds = new Map(
    changes?.seeds?.map((change) => [change.draftSeedSlugId, change]),
  );
  for (const change of patch.seeds ?? [])
    seeds.set(change.draftSeedSlugId, change);
  // Comparing with the opening version drops reversions, including a new
  // statement removed before saving. Only the global Save reads the server.
  const review = reviewMappingDraft({
    original: { draft: original },
    current: { draft: original },
    mine: { ...changes, ...patch, seeds: [...seeds.values()] },
  });
  if (review.kind === "ready")
    return { state: "editing", original, changes: review.changes };
}
