import type { Locale } from "#lib/paraglide/runtime.js";

import { normalizeUserRichTextHtml } from "../../../../shared/src/richTextHtml.js";
import { ApiRequestError } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  cacheSavedDraft,
  draftQuery,
  type DraftRead,
  type DraftWrite,
  refreshDraftOverview,
} from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationDraftMappingCreate,
  postApiV1ConversationDraftMappingDuplicate,
  postApiV1ConversationDraftMappingResolve,
  postApiV1ConversationDraftMappingSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftMappingCreateData,
  PostApiV1ConversationDraftMappingDuplicateData,
  PostApiV1ConversationDraftMappingResolveResponse as Resolution,
  PostApiV1ConversationDraftMappingSaveData,
} from "./generated/types.gen.js";
import { SessionChangedError } from "./session-changed-error.js";

export const mappingDraftKey = "mapping-draft";
export type MappingDraftChange =
  PostApiV1ConversationDraftMappingSaveData["body"]["change"];

export function confirmsMappingDraftChange({
  draft,
  change,
}: {
  draft: Extract<Resolution, { kind: "draft" }>["draft"];
  change: MappingDraftChange;
}): boolean {
  if (change.kind === "batch") {
    for (const field of [
      "votingPresentation",
      "allowParticipantStatements",
      "aiLabelingEnabled",
      "preferredOpinionGroupCount",
      "communityResultsVisibility",
    ] as const)
      if (change[field] !== undefined && change[field] !== draft[field])
        return false;
  }
  if (change.kind === "title" || change.kind === "batch")
    return (
      (change.conversationTitle === undefined ||
        draft.conversationTitle === change.conversationTitle) &&
      (change.conversationBody === undefined ||
        normalizeUserRichTextHtml(draft.conversationBody ?? "") ===
          normalizeUserRichTextHtml(change.conversationBody ?? "")) &&
      (change.kind === "batch"
        ? !change.seeds ||
          change.seeds.every((seed) =>
            confirmsMappingDraftChange({ draft, change: seed }),
          )
        : change.preModerationEnabledOverride === undefined ||
          (draft.preModerationEnabledOverride ?? null) ===
            change.preModerationEnabledOverride)
    );
  const seed = draft.seedOpinions.find(
    ({ draftSeedSlugId }) => draftSeedSlugId === change.draftSeedSlugId,
  );
  return change.kind === "removeSeedOpinion"
    ? seed === undefined
    : seed?.content === change.content;
}

export type DuplicateMappingDraftSource =
  PostApiV1ConversationDraftMappingDuplicateData["body"]["source"];

export async function duplicateMappingDraft({
  client,
  locale,
  body,
}: {
  client: Client;
  locale: Locale;
  body: PostApiV1ConversationDraftMappingDuplicateData["body"];
}) {
  const { data } = await postApiV1ConversationDraftMappingDuplicate({
    client,
    headers: apiLanguageHeaders(locale),
    body,
    throwOnError: true,
  });
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
}

export async function createMappingDraft({
  client,
  cache,
  getUserId,
  body,
}: DraftWrite & {
  body: PostApiV1ConversationDraftMappingCreateData["body"];
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftMappingCreate({
    client,
    body,
    throwOnError: true,
  });
  if (getUserId() !== userId) throw new SessionChangedError();
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  refreshDraftOverview({
    cache,
    userId,
    projectSlugId: body.projectSlugId,
  });
}

export async function saveMappingDraft({
  client,
  cache,
  getUserId,
  body,
}: DraftWrite & { body: PostApiV1ConversationDraftMappingSaveData["body"] }) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftMappingSave({
    client,
    body,
    throwOnError: true,
  });
  if (
    data.draftSlugId !== body.draftSlugId ||
    data.revision !== body.expectedRevision + 1 ||
    !confirmsMappingDraftChange({ draft: data, change: body.change })
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  if (userId !== getUserId()) throw new SessionChangedError();
  // The method response omits Settings. Never pair a new revision with
  // stale settings; the editor will refresh the full authorized resolution.
  if (!body.settings)
    cacheSavedDraft({ cache, userId, key: mappingDraftKey, draft: data });
}

export function mappingDraftQuery({
  sharePublishedOutcome,
  ...scope
}: Omit<DraftRead, "onUnavailable"> & { sharePublishedOutcome?: boolean }) {
  return draftQuery({
    key: mappingDraftKey,
    resolve: postApiV1ConversationDraftMappingResolve<true>,
    scope,
    sharePublishedOutcome,
  });
}
