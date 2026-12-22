import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import {
  type ActivityReportScope,
  otherReportFrames,
  reportRefetchInterval,
} from "./activity-report-scope.js";
import { retireParticipantSurvey } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  postApiV1ConversationManagementComparisonsReport,
  postApiV1ConversationParticipantComparisonsReport,
} from "./generated/sdk.gen.js";
import type { PostApiV1ConversationParticipantComparisonsReportResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ComparisonReport = Extract<
  PostApiV1ConversationParticipantComparisonsReportResponse,
  { kind: "report" }
>;

export const comparisonReportKey = "comparison-report";

export function comparisonReportOptions({
  scope,
  checkpointSlugId,
  enabled = true,
}: {
  scope: ActivityReportScope;
  checkpointSlugId?: string;
  enabled?: boolean;
}) {
  const { client, conversationSlugId, audience, locale } = scope;
  const userId = scope.getUserId?.();
  const resource = [comparisonReportKey, conversationSlugId, audience, userId];
  const headers = apiLanguageHeaders(locale);
  const read =
    audience === "management"
      ? postApiV1ConversationManagementComparisonsReport
      : postApiV1ConversationParticipantComparisonsReport;
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId:
        audience === "management" ? conversationSlugId : undefined,
      participantMethodReportSlugId:
        audience === "participant" ? conversationSlugId : undefined,
    },
    queryKey: [
      ...resource,
      headers["Accept-Language"],
      checkpointSlugId,
      enabled,
    ],
    queryFn:
      enabled && client && (!scope.getUserId || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            try {
              const { data } = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId, checkpointSlugId },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (userId !== scope.getUserId?.())
                throw new SessionChangedError();
              if (data.kind === "restricted") {
                const otherReportReads = otherReportFrames({
                  queryKey,
                  restricted: true,
                });
                if (audience === "participant")
                  retireParticipantSurvey({ cache, conversationSlugId });
                await cache.cancelQueries(otherReportReads);
                throwIfAborted(signal);
                cache.setQueriesData(otherReportReads, data);
              }
              return data;
            } catch (error) {
              if (signal.aborted || userId !== scope.getUserId?.()) throw error;
              scope.onSessionError?.(error);
              // A missing checkpoint does not revoke the current report.
              if (
                checkpointSlugId !== undefined &&
                hasHttpStatus(error, [400, 404])
              )
                return { kind: "missing-checkpoint" } as const;
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              if (audience === "participant")
                retireParticipantSurvey({ cache, conversationSlugId });
              const unavailable = { kind: "unavailable" } as const;
              const otherReportReads = otherReportFrames({
                queryKey,
                restricted: false,
              });
              await cache.cancelQueries(otherReportReads);
              throwIfAborted(signal);
              cache.setQueriesData(otherReportReads, unavailable);
              return unavailable;
            }
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: enabled ? reportRefetchInterval : false,
    ...safeReadRetry,
  });
}
