import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { retireParticipantSurvey } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementMappingReport,
  postApiV1ConversationManagementMappingReportLabels,
  postApiV1ConversationParticipantMappingReport,
  postApiV1ConversationParticipantMappingReportLabels,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantMappingReportData,
  PostApiV1ConversationParticipantMappingReportResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type MappingReportScope = {
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
} & (
  | {
      audience: "participant";
      getUserId?: undefined;
      onSessionError?: undefined;
    }
  | {
      audience: "management" | "participant";
      getUserId: () => string | undefined;
      onSessionError: (error: unknown) => void;
    }
);

export const mappingReportKey = "mapping-report";
export const mappingLabelsKey = "mapping-labels";

export type MappingReport = Extract<
  PostApiV1ConversationParticipantMappingReportResponse,
  { kind: "report" }
>;
export type MappingAnalysisView =
  MappingReport["analysisView"]["requestedView"];

// The cursor identifies a candidate, not a revision of its descriptions.
// Retire overlays (including in-flight reads) on a fresh full report.
export function mappingLabelsOptions({
  scope,
  descriptionCursor,
  reportUpdatedAt,
  paused,
}: {
  scope: MappingReportScope;
  descriptionCursor: string | undefined;
  reportUpdatedAt: number;
  paused: boolean;
}) {
  const { client, conversationSlugId, audience, locale } = scope;
  const userId = scope.getUserId?.();
  const headers = apiLanguageHeaders(locale);
  const read =
    audience === "management"
      ? postApiV1ConversationManagementMappingReportLabels
      : postApiV1ConversationParticipantMappingReportLabels;
  return queryOptions({
    queryKey: [
      mappingLabelsKey,
      conversationSlugId,
      audience,
      userId,
      headers["Accept-Language"],
      descriptionCursor,
      reportUpdatedAt,
    ],
    // Full reads already supply labels and register language demand. Only a
    // paused result can outlive every query that would refresh its labels.
    enabled: paused && !!descriptionCursor,
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId:
        audience === "management" ? conversationSlugId : undefined,
      participantMethodReportSlugId:
        audience === "participant" ? conversationSlugId : undefined,
    },
    queryFn:
      descriptionCursor && client && (!scope.getUserId || userId)
        ? async ({ signal, client: cache }) => {
            try {
              const { data } = await read({
                client,
                headers,
                signal,
                body: { conversationSlugId, descriptionCursor },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (scope.getUserId?.() !== userId)
                throw new SessionChangedError();
              return data;
            } catch (error) {
              if (signal.aborted || scope.getUserId?.() !== userId) throw error;
              scope.onSessionError?.(error);
              if (hasHttpStatus(error, [401, 403, 404])) {
                if (audience === "participant")
                  retireParticipantSurvey({ cache, conversationSlugId });
                await cache.resetQueries({
                  queryKey: [
                    mappingReportKey,
                    conversationSlugId,
                    audience,
                    userId,
                  ],
                });
              }
              throw error;
            }
          }
        : skipToken,
    gcTime: 0,
    ...safeReadRetry,
  });
}

export function readMappingAnalysisView(
  value: string | null,
): MappingAnalysisView {
  switch (value) {
    case "2":
    case "3":
    case "4":
    case "5":
    case "6":
    case "auto":
      return value;
    case null:
    default:
      return "facilitator_preference";
  }
}

export function mappingReportOptions({
  scope,
  analysisView = "facilitator_preference",
  checkpointSlugId,
  enabled = true,
}: {
  scope: MappingReportScope;
  enabled?: boolean;
} & Pick<
  PostApiV1ConversationParticipantMappingReportData["body"],
  "analysisView" | "checkpointSlugId"
>) {
  const { client, conversationSlugId, audience, locale } = scope;
  const userId = scope.getUserId?.();
  const resource = [mappingReportKey, conversationSlugId, audience, userId];
  const headers = apiLanguageHeaders(locale);
  const read =
    audience === "management"
      ? postApiV1ConversationManagementMappingReport
      : postApiV1ConversationParticipantMappingReport;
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
      analysisView,
      checkpointSlugId,
      enabled ? undefined : "inactive",
    ],
    queryFn:
      enabled && client && (!scope.getUserId || userId)
        ? async ({ signal, client: cache, queryKey }) => {
            const otherFrames = {
              queryKey: resource,
              predicate: (query: { queryKey: readonly unknown[] }) =>
                query.queryKey[4] !== queryKey[4] ||
                query.queryKey[5] !== queryKey[5] ||
                query.queryKey[6] !== queryKey[6],
            };
            const sessionChanged = () => scope.getUserId?.() !== userId;
            try {
              const { data } = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId, analysisView, checkpointSlugId },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (sessionChanged()) throw new SessionChangedError();
              if (data.kind === "restricted") {
                if (audience === "participant")
                  retireParticipantSurvey({ cache, conversationSlugId });
                await cache.cancelQueries(otherFrames);
                throwIfAborted(signal);
                cache.setQueriesData(otherFrames, data);
              }
              return data;
            } catch (error) {
              if (signal.aborted || sessionChanged()) throw error;
              scope.onSessionError?.(error);
              if (
                checkpointSlugId !== undefined &&
                hasHttpStatus(error, [400, 404])
              )
                return { kind: "missing-checkpoint" } as const;
              if (!hasHttpStatus(error, [401, 403, 404])) throw error;
              if (audience === "participant")
                retireParticipantSurvey({ cache, conversationSlugId });
              const unavailable = { kind: "unavailable" } as const;
              await cache.cancelQueries(otherFrames);
              throwIfAborted(signal);
              cache.setQueriesData(otherFrames, unavailable);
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
