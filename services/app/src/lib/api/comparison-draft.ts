import type { Locale } from "#lib/paraglide/runtime.js";

import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  cacheSavedDraft,
  type DraftWrite,
  refreshDraftOverview,
} from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationDraftComparisonsCreate,
  postApiV1ConversationDraftComparisonsDiscard,
  postApiV1ConversationDraftComparisonsDuplicate,
  postApiV1ConversationDraftComparisonsPublish,
  postApiV1ConversationDraftComparisonsSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftComparisonsCreateData,
  PostApiV1ConversationDraftComparisonsDiscardData,
  PostApiV1ConversationDraftComparisonsDuplicateData,
  PostApiV1ConversationDraftComparisonsPublishData,
  PostApiV1ConversationDraftComparisonsResolveResponse,
  PostApiV1ConversationDraftComparisonsSaveData,
} from "./generated/types.gen.js";
import { prioritizingDraftKey } from "./prioritizing-draft.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ComparisonDraftResolution =
  PostApiV1ConversationDraftComparisonsResolveResponse;
export type ComparisonDraftChange =
  PostApiV1ConversationDraftComparisonsSaveData["body"]["change"];

export async function duplicateComparisonDraft({
  client,
  locale,
  body,
}: {
  client: Client;
  locale: Locale;
  body: PostApiV1ConversationDraftComparisonsDuplicateData["body"];
}) {
  const { data } = await postApiV1ConversationDraftComparisonsDuplicate({
    client,
    headers: apiLanguageHeaders(locale),
    body,
    throwOnError: true,
  });
  if (data.draftSlugId !== body.draftSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
}

export async function discardComparisonDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftComparisonsDiscardData["body"];
}) {
  await postApiV1ConversationDraftComparisonsDiscard({
    client,
    body,
    throwOnError: true,
  });
}

export async function publishComparisonDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftComparisonsPublishData["body"];
}) {
  try {
    const { data } = await postApiV1ConversationDraftComparisonsPublish({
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
    if (isUncertainWrite(error)) return { kind: "unconfirmed" } as const;
    throw error;
  }
}

export async function createComparisonDraft({
  client,
  body,
  cache,
  getUserId,
}: DraftWrite & {
  body: PostApiV1ConversationDraftComparisonsCreateData["body"];
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftComparisonsCreate({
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
    projectSlugId: body.projectSlugId,
  });
}

export async function saveComparisonDraft({
  client,
  body,
  cache,
  getUserId,
  projectSlugId,
}: DraftWrite & {
  body: PostApiV1ConversationDraftComparisonsSaveData["body"];
  projectSlugId: string;
}) {
  const userId = getUserId();
  if (!userId) throw new SessionChangedError();
  const { data } = await postApiV1ConversationDraftComparisonsSave({
    client,
    body,
    throwOnError: true,
  });
  if (userId !== getUserId()) throw new SessionChangedError();
  if (
    data.draftSlugId !== body.draftSlugId ||
    data.projectSlugId !== projectSlugId ||
    data.revision !== body.expectedRevision + 1
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  // The method response omits settings. A switch also changes whether
  // submission approval applies, so wait for the full authorized snapshot.
  if (!body.settings && !body.change.switchTo)
    cacheSavedDraft({ cache, userId, key: prioritizingDraftKey, draft: data });
  return data;
}
