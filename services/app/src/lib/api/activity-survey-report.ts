import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementSurveyReport,
  postApiV1ConversationParticipantSurveyReport,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantSurveyReportData,
  PostApiV1ConversationParticipantSurveyReportResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ActivitySurveyReport = Extract<
  PostApiV1ConversationParticipantSurveyReportResponse,
  { kind: "report" }
>;

export type ActivitySurveyReportScope = {
  conversationSlugId: string;
  mapping?: PostApiV1ConversationParticipantSurveyReportData["body"]["mapping"];
  locale: Locale;
  client: Client | undefined;
} & (
  | { audience: "participant" }
  | {
      audience: "management";
      getUserId: () => string | undefined;
      onSessionError: (error: unknown) => void;
    }
);

export const activitySurveyReportKey = "activity-survey-report";

// A method read can discover a missed visibility change (including on
// unlisted activities). Don't keep a previously admitted Survey on failure.
export function retireParticipantSurvey({
  cache,
  conversationSlugId,
}: {
  cache: QueryClient;
  conversationSlugId: string;
}) {
  const filters = {
    queryKey: [activitySurveyReportKey, conversationSlugId, "participant"],
  };
  const surveys =
    cache.getQueriesData<PostApiV1ConversationParticipantSurveyReportResponse>(
      filters,
    );
  if (
    cache.isFetching(filters) ||
    surveys.some(([, data]) => data?.kind === "report")
  )
    void cache.resetQueries(filters);
}

export function activitySurveyReportOptions(scope: ActivitySurveyReportScope) {
  const { conversationSlugId, locale, client, audience } = scope;
  // The unqualified read already follows the facilitator's live selection.
  const mapping =
    scope.mapping?.checkpointSlugId === undefined &&
    scope.mapping?.analysisView === "facilitator_preference"
      ? undefined
      : scope.mapping;
  const userId =
    scope.audience === "management" ? scope.getUserId() : undefined;
  const resource = [
    activitySurveyReportKey,
    conversationSlugId,
    audience,
    userId,
  ];
  const headers = apiLanguageHeaders(locale);
  const language = headers["Accept-Language"];
  const read =
    audience === "management"
      ? postApiV1ConversationManagementSurveyReport
      : postApiV1ConversationParticipantSurveyReport;
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId:
        audience === "management" ? conversationSlugId : undefined,
    },
    queryKey: [
      ...resource,
      language,
      mapping?.analysisView,
      mapping?.checkpointSlugId,
    ],
    queryFn:
      client && (audience === "participant" || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            const sessionChanged = () =>
              scope.audience === "management" && userId !== scope.getUserId();
            const otherFrames = {
              queryKey: resource,
              predicate: (query: { queryKey: readonly unknown[] }) =>
                query.queryKey[4] !== language ||
                query.queryKey[5] !== mapping?.analysisView ||
                query.queryKey[6] !== mapping?.checkpointSlugId,
            };
            let data:
              | PostApiV1ConversationParticipantSurveyReportResponse
              | { kind: "unavailable" };
            try {
              const response = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId, mapping },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (sessionChanged()) throw new SessionChangedError();
              data = response.data;
            } catch (error) {
              if (signal.aborted || sessionChanged()) throw error;
              // A missing checkpoint says nothing about the other frames.
              if (
                mapping?.checkpointSlugId !== undefined &&
                hasHttpStatus(error, [400, 404])
              )
                return { kind: "unavailable" } as const;
              if (scope.audience === "management") scope.onSessionError(error);
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              data = { kind: "unavailable" };
            }
            if (data.kind !== "report") {
              // Survey and the method share participant results visibility.
              // Either read can be the first to observe a missed revocation.
              if (audience === "participant" && data.kind === "restricted") {
                const previous =
                  cache.getQueryData<PostApiV1ConversationParticipantSurveyReportResponse>(
                    queryKey,
                  );
                if (previous?.kind !== "restricted")
                  void cache.resetQueries({
                    predicate: ({ meta }) =>
                      meta?.participantMethodReportSlugId ===
                      conversationSlugId,
                  });
              }
              await cache.cancelQueries(otherFrames);
              throwIfAborted(signal);
              if (sessionChanged()) throw new SessionChangedError();
              cache.setQueriesData(otherFrames, data);
            }
            return data;
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: (query) =>
      query.state.status === "success" ? 15000 : false,
    ...safeReadRetry,
  });
}
