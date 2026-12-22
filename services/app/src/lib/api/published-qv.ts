import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import type { ActivityReportScope } from "./activity-report-scope.js";
import { retireParticipantSurvey } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationAnalysisInputModeSet,
  postApiV1ConversationManagementQvResults,
  postApiV1ConversationManagementQvSetup,
  postApiV1ConversationParticipantQvResults,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationAnalysisInputModeSetData,
  PostApiV1ConversationManagementQvSetupResponse,
} from "./generated/types.gen.js";
import {
  type PublishedActivityRead,
  publishedManagementOptions,
} from "./published-management-query.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const publishedQvSetupKey = "published-qv-setup";
export const qvResultsKey = "qv-results";
export type PublishedQvSetup = Exclude<
  PostApiV1ConversationManagementQvSetupResponse,
  string
>;

export async function selectQvAnalysisInput({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationAnalysisInputModeSetData["body"];
}) {
  const { data } = await postApiV1ConversationAnalysisInputModeSet({
    client,
    body,
    throwOnError: true,
  });
  return data;
}

export function publishedQvSetupOptions(scope: PublishedActivityRead) {
  return publishedManagementOptions({
    scope,
    key: publishedQvSetupKey,
    unavailable: "unavailable",
    read: (options) =>
      postApiV1ConversationManagementQvSetup({
        ...options,
        body: { conversationSlugId: scope.conversationSlugId },
      }),
  });
}

export function qvResultsOptions({
  audience,
  client,
  getUserId,
  conversationSlugId,
  locale,
  onSessionError,
}: ActivityReportScope) {
  const userId = getUserId?.();
  const headers = apiLanguageHeaders(locale);
  const fetchResults =
    audience === "management"
      ? postApiV1ConversationManagementQvResults
      : postApiV1ConversationParticipantQvResults;
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId:
        audience === "management" ? conversationSlugId : undefined,
      participantMethodReportSlugId:
        audience === "participant" ? conversationSlugId : undefined,
    },
    queryKey: [
      qvResultsKey,
      userId,
      conversationSlugId,
      headers["Accept-Language"],
      audience,
    ],
    queryFn:
      client && (!getUserId || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            throwIfAborted(signal);
            if (userId !== getUserId?.()) throw new SessionChangedError();
            let result;
            try {
              const { data } = await fetchResults({
                client,
                headers,
                signal,
                body: { conversationSlugId },
                throwOnError: true,
              });
              result = data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId?.()) throw error;
              onSessionError?.(error);
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              result = { status: "unavailable" } as const;
            }
            throwIfAborted(signal);
            if (userId !== getUserId?.()) throw new SessionChangedError();
            if (result.status !== "ready") {
              if (
                audience === "participant" &&
                (result.status === "restricted" ||
                  result.status === "unavailable")
              )
                retireParticipantSurvey({ cache, conversationSlugId });
              const acrossReaders =
                audience === "participant" &&
                (result.status === "restricted" || result.status === "open");
              const otherFrames = {
                queryKey: [qvResultsKey],
                predicate: (query: { queryKey: readonly unknown[] }) =>
                  query.queryKey[2] === conversationSlugId &&
                  query.queryKey[4] === audience &&
                  (query.queryKey[1] === userId
                    ? query.queryKey[3] !== queryKey[3]
                    : acrossReaders),
              };
              await cache.cancelQueries(otherFrames);
              throwIfAborted(signal);
              if (userId !== getUserId?.()) throw new SessionChangedError();
              cache.setQueriesData(otherFrames, result);
            }
            return result;
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    // Bounded fallback for mounted readers when the realtime stream is unavailable.
    refetchInterval: ({ state }) => {
      if (
        state.status !== "success" ||
        !state.data ||
        state.data.status === "unavailable"
      )
        return false;
      return state.data.status === "calculating" ||
        (state.data.status === "ready" &&
          state.data.refreshStatus === "calculating")
        ? 3000
        : 15000;
    },
    ...safeReadRetry,
  });
}
