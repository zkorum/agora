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
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementMappingReport,
  postApiV1ConversationManagementMappingReportLabels,
  postApiV1ConversationParticipantMappingReport,
  postApiV1ConversationParticipantMappingReportLabels,
  postApiV1ParticipantMappingDescriptionsRequest,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantMappingReportData,
  PostApiV1ConversationParticipantMappingReportResponse,
  PostApiV1ParticipantMappingDescriptionsRequestData,
} from "./generated/types.gen.js";
import {
  translationFailure,
  type TranslationOutcome,
} from "./participant-translation.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";
import { boundedBallotRequest } from "./write-recovery.js";

export const mappingReportKey = "mapping-report";
export const mappingLabelsKey = "mapping-labels";

export type MappingReport = Extract<
  PostApiV1ConversationParticipantMappingReportResponse,
  { kind: "report" }
>;
export type MappingAnalysisView =
  MappingReport["analysisView"]["requestedView"];

export type MappingDescriptionRequest =
  PostApiV1ParticipantMappingDescriptionsRequestData["body"];

export async function requestMappingDescriptions({
  client,
  locale,
  body,
  signal,
  token,
}: {
  client: Client;
  locale: ActivityReportScope["locale"];
  body: MappingDescriptionRequest;
  signal: AbortSignal;
  token?: string;
}): Promise<TranslationOutcome> {
  try {
    const { data } = await boundedBallotRequest({
      signal,
      request: (signal) =>
        postApiV1ParticipantMappingDescriptionsRequest({
          client,
          signal,
          headers: {
            ...apiLanguageHeaders(locale),
            ...(token ? { "x-turnstile-token": token } : {}),
          },
          body,
          throwOnError: true,
        }),
    });
    return data.status === "requested" ? "pending" : "available";
  } catch (error) {
    return translationFailure({ error, token });
  }
}

export function mappingLabelsOptions({
  scope,
  descriptionCursor,
  reportUpdatedAt,
  paused,
}: {
  scope: ActivityReportScope;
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
  scope: ActivityReportScope;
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
                const otherFrames = otherReportFrames({
                  queryKey,
                  restricted: true,
                });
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
              const otherFrames = otherReportFrames({
                queryKey,
                restricted: false,
              });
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
    refetchInterval: enabled ? reportRefetchInterval : false,
    ...safeReadRetry,
  });
}
