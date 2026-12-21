import {
  matchQuery,
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import {
  type ActivityReportScope,
  reportRefetchInterval,
} from "./activity-report-scope.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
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

type SurveyRequest = PostApiV1ConversationParticipantSurveyReportData["body"];
export type ActivitySurveyReportScope = ActivityReportScope &
  (
    | { mapping?: SurveyRequest["mapping"]; comparison?: never }
    | { comparison?: SurveyRequest["comparison"]; mapping?: never }
  );

export function surveyFrameMismatch({
  method,
  expected,
  survey,
}: {
  method: "mapping" | "comparisons";
  expected: string | undefined;
  survey: ActivitySurveyReport;
}) {
  // Mapping can serve overall-only answers from the original close without
  // an associated map. A comparison report belongs to one publication.
  if (method === "mapping" && !survey.surveyFrame) return false;
  return expected !== survey.surveyFrame;
}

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
  const comparison = scope.comparison;
  const userId = scope.getUserId?.();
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
      comparison?.checkpointSlugId,
    ],
    queryFn:
      client && (!scope.getUserId || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            const sessionChanged = () => userId !== scope.getUserId?.();
            let data:
              | PostApiV1ConversationParticipantSurveyReportResponse
              | { kind: "unavailable" };
            try {
              const response = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId, mapping, comparison },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (sessionChanged()) throw new SessionChangedError();
              data = response.data;
            } catch (error) {
              if (signal.aborted || sessionChanged()) throw error;
              // A missing checkpoint says nothing about the other frames.
              if (
                (mapping?.checkpointSlugId !== undefined ||
                  comparison?.checkpointSlugId !== undefined) &&
                hasHttpStatus(error, [400, 404])
              )
                return { kind: "unavailable" } as const;
              scope.onSessionError?.(error);
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              data = { kind: "unavailable" };
            }
            if (data.kind === "unavailable" && "reason" in data) return data;
            if (data.kind !== "report") {
              // Survey and the method share participant results visibility.
              // Either read can be the first to observe a missed revocation.
              const restricted =
                audience === "participant" && data.kind === "restricted";
              if (restricted) {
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
              // Public visibility also covers an unsigned frame cached before
              // sign-in. Session failures remain specific to the current reader.
              const otherFrames = {
                queryKey: restricted
                  ? [activitySurveyReportKey, conversationSlugId, audience]
                  : resource,
                predicate: (query) =>
                  !matchQuery({ queryKey, exact: true }, query),
              } satisfies QueryFilters;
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
    refetchInterval: reportRefetchInterval,
    ...safeReadRetry,
  });
}
