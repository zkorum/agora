import type { Locale } from "#lib/paraglide/runtime.js";

import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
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
  postApiV1ConversationDraftQvCreate,
  postApiV1ConversationDraftQvDiscard,
  postApiV1ConversationDraftQvDuplicate,
  postApiV1ConversationDraftQvPublish,
  postApiV1ConversationDraftQvResolve,
  postApiV1ConversationDraftQvSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftQvCreateData,
  PostApiV1ConversationDraftQvDiscardData,
  PostApiV1ConversationDraftQvDuplicateData,
  PostApiV1ConversationDraftQvPublishData,
  PostApiV1ConversationDraftQvResolveResponse as Resolution,
  PostApiV1ConversationDraftQvSaveData,
} from "./generated/types.gen.js";
import { SessionChangedError } from "./session-changed-error.js";

export const qvDraftKey = "qv-draft";
export type QvDraftResolution = Resolution;
export type QvDraftChange =
  PostApiV1ConversationDraftQvSaveData["body"]["change"];

export async function duplicateQvDraft({
  client,
  locale,
  body,
}: {
  client: Client;
  locale: Locale;
  body: PostApiV1ConversationDraftQvDuplicateData["body"];
}) {
  const { data } = await postApiV1ConversationDraftQvDuplicate({
    client,
    headers: apiLanguageHeaders(locale),
    body,
    throwOnError: true,
  });
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
}

export async function discardQvDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftQvDiscardData["body"];
}) {
  await postApiV1ConversationDraftQvDiscard({
    client,
    body,
    throwOnError: true,
  });
}

export async function publishQvDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftQvPublishData["body"];
}) {
  try {
    const { data } = await postApiV1ConversationDraftQvPublish({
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

export async function createQvDraft({
  client,
  body,
  cache,
  getUserId,
}: DraftWrite & { body: PostApiV1ConversationDraftQvCreateData["body"] }) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftQvCreate({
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

export async function saveQvDraft({
  client,
  body,
  cache,
  getUserId,
  projectManagementSlugId,
}: DraftWrite & {
  body: PostApiV1ConversationDraftQvSaveData["body"];
  projectManagementSlugId: string;
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftQvSave({
    client,
    body,
    throwOnError: true,
  });
  if (userId !== getUserId()) throw new SessionChangedError();
  if (
    data.draftSlugId !== body.draftSlugId ||
    data.projectManagementSlugId !== projectManagementSlugId ||
    data.revision !== body.expectedRevision + 1
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  if (!body.settings)
    cacheSavedDraft({ cache, userId, key: qvDraftKey, draft: data });
}

export function qvDraftQuery(scope: DraftRead) {
  return draftQuery({
    key: qvDraftKey,
    resolve: postApiV1ConversationDraftQvResolve<true>,
    scope,
  });
}
