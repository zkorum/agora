import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { refreshLiveReportQueries } from "./activity-report-cache.js";
import { hasHttpStatus, isUncertainWrite } from "./api-request-error.js";
import { comparisonReportKey } from "./comparison-report.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementModerationParticipantApply as apply,
  postApiV1ConversationManagementModerationParticipantLift as lift,
  postApiV1ConversationManagementModerationParticipantList as list,
  postApiV1ConversationManagementModerationParticipantOutcome as outcome,
  postApiV1ConversationManagementModerationParticipantPreview as preview,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementModerationParticipantApplyData,
  PostApiV1ConversationManagementModerationParticipantLiftData,
  PostApiV1ConversationManagementModerationParticipantListResponse,
  PostApiV1ConversationManagementModerationParticipantPreviewData,
} from "./generated/types.gen.js";
import { mappingLabelsKey, mappingReportKey } from "./mapping-report.js";
import { projectManagementOverviewKey } from "./project-management-overview.js";
import { managedGatheringResponsesKey } from "./published-gathering.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";
import { boundedBallotRequest, recheckWrite } from "./write-recovery.js";

export type ParticipantModerationDecision =
  PostApiV1ConversationManagementModerationParticipantApplyData["body"];
export type ParticipantModerationLift =
  PostApiV1ConversationManagementModerationParticipantLiftData["body"];
export type ParticipantRestriction =
  PostApiV1ConversationManagementModerationParticipantListResponse["restrictions"][number];
type Target =
  PostApiV1ConversationManagementModerationParticipantPreviewData["body"];

interface ReadScope {
  client: Client | undefined;
  conversationSlugId: string;
  getUserId: () => string | undefined;
  onError: (error: unknown) => void;
}

export const participantRestrictionsKey = "participant-restrictions";
const previewKey = "participant-moderation-preview";

function moderationOptions<T>({
  scope: { client, conversationSlugId, getUserId, onError },
  parameters,
  read,
}: {
  scope: ReadScope;
  parameters: readonly string[];
  read:
    | ((options: {
        client: Client;
        signal: AbortSignal;
        throwOnError: true;
      }) => Promise<{ data: T }>)
    | undefined;
}) {
  const userId = getUserId();
  return queryOptions({
    queryKey: ["moderation-feed", userId, conversationSlugId, ...parameters],
    meta: {
      privateResultsUserId: userId,
      moderatedConversationSlugId: conversationSlugId,
    },
    gcTime: 0,
    staleTime: 0,
    ...safeReadRetry,
    queryFn:
      !userId || !client || !read
        ? skipToken
        : async ({ signal }) => {
            if (getUserId() !== userId) throw new SessionChangedError();
            try {
              const { data } = await read({
                client,
                signal,
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (getUserId() !== userId) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (!signal.aborted && getUserId() === userId) onError(error);
              throw error;
            }
          },
  });
}

export function participantRestrictionsOptions(scope: ReadScope) {
  return moderationOptions({
    scope,
    parameters: [participantRestrictionsKey],
    read: (options) =>
      list({
        ...options,
        body: { conversationSlugId: scope.conversationSlugId },
      }),
  });
}

export function participantPreviewOptions({
  scope,
  body,
}: {
  scope: ReadScope;
  body: Target | undefined;
}) {
  return moderationOptions({
    scope,
    parameters: body
      ? [previewKey, body.contributionSlugId, body.scope]
      : [previewKey],
    read: body ? (options) => preview({ ...options, body }) : undefined,
  });
}

export function moderationTargetChanged(error: unknown) {
  return hasHttpStatus(error, [404, 409, 410]);
}

export async function confirmParticipantModeration({
  client,
  signal,
  body,
  checkOnly,
  current,
  onReadError,
}: {
  client: Client;
  signal: AbortSignal;
  body: ParticipantModerationDecision | ParticipantModerationLift;
  checkOnly: boolean;
  current: () => boolean;
  onReadError: (error: unknown) => void;
}) {
  const { conversationSlugId, decisionSlugId } = body;
  if (!checkOnly) {
    try {
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          "restrictionSlugId" in body
            ? lift({ client, signal, body, throwOnError: true })
            : apply({ client, signal, body, throwOnError: true }),
      });
      if (data.confirmed) return true;
    } catch (error) {
      if (!isUncertainWrite(error)) throw error;
    }
  }
  if (!current()) return false;
  return (
    (await recheckWrite({
      signal,
      onReadError,
      read: async () => {
        if (!current()) return false;
        const { data } = await boundedBallotRequest({
          signal,
          request: (signal) =>
            outcome({
              client,
              signal,
              body: { conversationSlugId, decisionSlugId },
              throwOnError: true,
            }),
        });
        return data.confirmed;
      },
    })) ?? false
  );
}

export function refreshParticipantModeration({
  cache,
  userId,
  scope,
  body,
}: {
  cache: QueryClient;
  userId: string;
  scope: Target["scope"];
  body: ParticipantModerationDecision | ParticipantModerationLift;
}) {
  const { conversationSlugId } = body;
  const moved = "moveAll" in body && body.moveAll;
  const affected = (slug: unknown) =>
    typeof slug === "string" &&
    (scope === "project" || slug === conversationSlugId);
  void refreshLiveReportQueries({
    cache,
    filters: {
      predicate: ({ meta, queryKey: [key, first, second, section] }) => {
        if (key === "moderation-feed" && section === participantRestrictionsKey)
          return first === userId && affected(second);
        if (!moved) return false;
        if (key === projectManagementOverviewKey) return first === userId;
        if (key === "moderation-feed")
          return (
            first === userId &&
            affected(second) &&
            section !== "selection" &&
            section !== previewKey
          );
        if (affected(meta?.participantMethodReportSlugId)) return true;
        if (key === managedGatheringResponsesKey)
          return first === userId && affected(second);
        if (key === "branded-conversation-page") return affected(second);
        return (
          affected(first) &&
          (key === "conversation-page" ||
            key === mappingReportKey ||
            key === mappingLabelsKey ||
            key === comparisonReportKey)
        );
      },
    },
  });
}
