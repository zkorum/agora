import type { Locale } from "#lib/paraglide/runtime.js";

import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  draftQuery,
  type DraftRead,
  type DraftWrite,
  refreshDraftOverview,
} from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationDraftGatheringAmendmentCreate,
  postApiV1ConversationDraftGatheringCreate,
  postApiV1ConversationDraftGatheringDiscard,
  postApiV1ConversationDraftGatheringDuplicate,
  postApiV1ConversationDraftGatheringPublish,
  postApiV1ConversationDraftGatheringResolve,
  postApiV1ConversationDraftGatheringSave,
  postApiV1ConversationDraftSettingsSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftGatheringAmendmentCreateData,
  PostApiV1ConversationDraftGatheringCreateData,
  PostApiV1ConversationDraftGatheringDuplicateData,
  PostApiV1ConversationDraftGatheringPublishData,
  PostApiV1ConversationDraftGatheringResolveResponse as Resolution,
  PostApiV1ConversationDraftGatheringSaveData,
  PostApiV1ConversationDraftSettingsSaveData,
} from "./generated/types.gen.js";
import { SessionChangedError } from "./session-changed-error.js";

export const gatheringDraftKey = "gathering-draft";
export type GatheringDraftChange =
  PostApiV1ConversationDraftGatheringSaveData["body"]["change"];
export type GatheringDraftResolution = Resolution;
type GatheringSave = PostApiV1ConversationDraftGatheringSaveData["body"];
type SettingsSave = PostApiV1ConversationDraftSettingsSaveData["body"] & {
  change?: never;
};
export type GatheringDraftSubmission =
  | Pick<GatheringSave, "change" | "settings">
  | Pick<SettingsSave, "change" | "settings">;

export async function discardGatheringDraft({
  client,
  draftSlugId,
  expectedRevision,
}: {
  client: Client;
  draftSlugId: string;
  expectedRevision: number;
}) {
  const { data } = await postApiV1ConversationDraftGatheringDiscard({
    client,
    body: { draftSlugId, expectedRevision },
    throwOnError: true,
  });
  return data.success;
}

export async function duplicateGatheringDraft({
  client,
  locale,
  body,
}: {
  client: Client;
  locale: Locale;
  body: PostApiV1ConversationDraftGatheringDuplicateData["body"];
}) {
  const { data } = await postApiV1ConversationDraftGatheringDuplicate({
    client,
    headers: apiLanguageHeaders(locale),
    body,
    throwOnError: true,
  });
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
}

export async function publishGatheringDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftGatheringPublishData["body"];
}) {
  try {
    const { data } = await postApiV1ConversationDraftGatheringPublish({
      client,
      body,
      throwOnError: true,
    });
    return data.success
      ? {
          kind: "published" as const,
          conversationSlugId: data.conversationSlugId,
        }
      : { kind: "rejected" as const, failure: data.failure };
  } catch (error) {
    if (isUncertainWrite(error)) return { kind: "unconfirmed" as const };
    throw error;
  }
}

export async function createGatheringDraft({
  client,
  body,
  cache,
  getUserId,
}: DraftWrite & {
  body:
    | PostApiV1ConversationDraftGatheringCreateData["body"]
    | PostApiV1ConversationDraftGatheringAmendmentCreateData["body"];
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } =
    "sourceConversationSlugId" in body
      ? await postApiV1ConversationDraftGatheringAmendmentCreate({
          client,
          body,
          throwOnError: true,
        })
      : await postApiV1ConversationDraftGatheringCreate({
          client,
          body,
          throwOnError: true,
        });
  if (userId !== getUserId()) throw new SessionChangedError();
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  refreshDraftOverview({
    cache,
    userId,
    projectManagementSlugId: body.projectManagementSlugId,
  });
}

export async function saveGatheringDraft({
  client,
  body,
  getUserId,
}: Pick<DraftWrite, "client" | "getUserId"> & {
  body: GatheringSave | SettingsSave;
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  if (!body.change) {
    const { data } = await postApiV1ConversationDraftSettingsSave({
      client,
      body,
      throwOnError: true,
    });
    if (userId !== getUserId()) throw new SessionChangedError();
    if (data.revision !== body.expectedRevision + 1)
      throw new ApiRequestError({ kind: "invalid-response" });
    return;
  }
  const { data } = await postApiV1ConversationDraftGatheringSave({
    client,
    body,
    throwOnError: true,
  });
  if (userId !== getUserId()) throw new SessionChangedError();
  if (
    data.draftSlugId !== body.draftSlugId ||
    data.revision !== body.expectedRevision + 1
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  // The editor refreshes the complete resolution after confirmation. The
  // method reply lacks Settings and may already precede a collaborator's edit.
}

export function gatheringDraftQuery(scope: DraftRead) {
  return draftQuery({
    key: gatheringDraftKey,
    resolve: postApiV1ConversationDraftGatheringResolve<true>,
    scope,
  });
}
