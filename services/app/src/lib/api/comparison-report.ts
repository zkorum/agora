import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { retireParticipantSurvey } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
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

export type ComparisonReportScope = {
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
} & (
  | { audience: "participant" }
  | {
      audience: "management";
      getUserId: () => string | undefined;
      onSessionError: (error: unknown) => void;
    }
);

export const comparisonReportKey = "comparison-report";

export function comparisonReportOptions({
  scope,
  checkpointSlugId,
  enabled = true,
}: {
  scope: ComparisonReportScope;
  checkpointSlugId?: string;
  enabled?: boolean;
}) {
  const { client, conversationSlugId, audience, locale } = scope;
  const userId =
    scope.audience === "management" ? scope.getUserId() : undefined;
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
      enabled && client && (audience === "participant" || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            const otherReportReads = {
              queryKey: resource,
              predicate: (query: { queryKey: readonly unknown[] }) =>
                query.queryKey[4] !== queryKey[4] ||
                query.queryKey[5] !== queryKey[5],
            };
            try {
              const { data } = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId, checkpointSlugId },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (
                scope.audience === "management" &&
                userId !== scope.getUserId()
              )
                throw new SessionChangedError();
              if (data.kind === "restricted") {
                if (audience === "participant")
                  retireParticipantSurvey({ cache, conversationSlugId });
                await cache.cancelQueries(otherReportReads);
                throwIfAborted(signal);
                cache.setQueriesData(otherReportReads, data);
              }
              return data;
            } catch (error) {
              if (signal.aborted) throw error;
              if (scope.audience === "management") {
                if (userId !== scope.getUserId()) throw error;
                scope.onSessionError(error);
              }
              // A missing checkpoint does not revoke the current report.
              if (hasHttpStatus(error, 404) && checkpointSlugId)
                return { kind: "missing-checkpoint" } as const;
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              if (audience === "participant")
                retireParticipantSurvey({ cache, conversationSlugId });
              const unavailable = { kind: "unavailable" } as const;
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
    refetchInterval: (query) =>
      enabled && query.state.status === "success" ? 15000 : false,
    ...safeReadRetry,
  });
}
