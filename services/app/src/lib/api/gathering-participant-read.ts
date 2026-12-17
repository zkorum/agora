import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { retireParticipantSurvey } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
import {
  apiLanguageHeaders,
  readerLanguageHeaders,
} from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantGatheringRead,
  postApiV1ConversationParticipantGatheringReport,
  postApiV1GatheringResponsesList,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantGatheringReadData,
  PostApiV1ConversationSubmissionSaveData,
  PostApiV1GatheringResponsesListResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

interface ReadScope {
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
  getUserId?: () => string | undefined;
  onSessionError?: (error: unknown) => void;
}

export const publicGatheringFormatKey = "public-gathering-format";
export const publicGatheringResponsesKey = "public-gathering-responses";
export const publicGatheringRefreshInterval = 15_000;
export const ownGatheringResponseKey = "own-gathering-response";

export type GatheringOutcome =
  | NonNullable<
      PostApiV1ConversationParticipantGatheringReadData["body"]["outcome"]
    >
  | {
      kind: "review";
      answers: Extract<
        PostApiV1ConversationSubmissionSaveData["body"]["body"],
        { kind: "gatheringResponse" }
      >["answers"];
      submissionSlugId: string;
      revision: number;
    }
  | {
      kind: "cancelReview";
      submissionSlugId: string;
      revision: number;
    };

export interface GatheringDraft {
  submissionSlugId?: string;
  pendingRevision?: number;
  values?: Record<string, string>;
  editing: boolean;
  uncertain?: GatheringOutcome;
  responseSlugId?: string;
}

export function gatheringFormatOptions({
  client,
  conversationSlugId,
  locale,
  getUserId,
  onSessionError,
}: ReadScope) {
  const userId = getUserId?.();
  const headers = readerLanguageHeaders(locale);
  return queryOptions({
    meta: {
      participantMethodReportSlugId: conversationSlugId,
      privateResultsUserId: userId,
    },
    queryKey: [
      publicGatheringFormatKey,
      conversationSlugId,
      headers["Accept-Language"],
      userId,
    ],
    queryFn:
      client && (!getUserId || userId)
        ? async ({ signal, client: cache }) => {
            const collection = {
              queryKey: [publicGatheringResponsesKey, conversationSlugId],
            };
            try {
              const { data } =
                await postApiV1ConversationParticipantGatheringReport({
                  client,
                  body: { conversationSlugId },
                  headers,
                  signal,
                  throwOnError: true,
                });
              throwIfAborted(signal);
              if (getUserId?.() !== userId) throw new SessionChangedError();
              if (
                data.collectionRestriction !== undefined ||
                data.responseVisibility !== "everyone"
              ) {
                retireParticipantSurvey({ cache, conversationSlugId });
                await cache.cancelQueries(collection);
                throwIfAborted(signal);
                if (getUserId?.() !== userId) throw new SessionChangedError();
                cache.removeQueries(collection);
              }
              return data;
            } catch (error) {
              if (signal.aborted || getUserId?.() !== userId) throw error;
              onSessionError?.(error);
              if (hasHttpStatus(error, [401, 403, 404]))
                cache.removeQueries(collection);
              throw error;
            }
          }
        : skipToken,
    refetchInterval: (query) =>
      query.state.status === "success" ? publicGatheringRefreshInterval : false,
    ...safeReadRetry,
  });
}

interface GatheringCursor {
  beforeResponseId?: number;
  offset: number;
}

export function publicGatheringResponsesOptions({
  client,
  conversationSlugId,
  locale,
  getRequiredCount,
  getUserId,
  onSessionError,
}: ReadScope & { getRequiredCount: () => number }) {
  const userId = getUserId?.();
  const first: GatheringCursor = { offset: 0 };
  const resource = [publicGatheringResponsesKey, conversationSlugId];
  const language = apiLanguageHeaders(locale)["Accept-Language"];
  return infiniteQueryOptions({
    meta: {
      participantMethodReportSlugId: conversationSlugId,
      privateResultsUserId: userId,
    },
    queryKey: [...resource, language, userId],
    gcTime: publicGatheringRefreshInterval,
    initialPageParam: first,
    queryFn:
      client && (!getUserId || userId)
        ? async ({ signal, pageParam, client: cache, queryKey }) => {
            function retireOtherWindows() {
              cache.removeQueries({
                queryKey: resource,
                predicate: (query) =>
                  query.queryKey[2] !== language ||
                  query.queryKey[3] !== userId,
              });
            }
            try {
              const page = await readGatheringWindow({
                client,
                conversationSlugId,
                locale,
                signal,
                cursor: pageParam,
                getRequiredCount,
              });
              throwIfAborted(signal);
              if (getUserId?.() !== userId) throw new SessionChangedError();
              if (page.accessibleCount === 0) {
                retireOtherWindows();
                if (pageParam.offset > 0) {
                  // Replace the whole collection, not just the requested tail.
                  void cache.cancelQueries({ queryKey, exact: true });
                  cache.setQueryData(queryKey, {
                    pages: [page],
                    pageParams: [first],
                  });
                }
              }
              return page;
            } catch (error) {
              if (signal.aborted || getUserId?.() !== userId) throw error;
              onSessionError?.(error);
              if (hasHttpStatus(error, [401, 403, 404])) {
                retireOtherWindows();
                // Keep Retry, but never let a later outage revive denied text.
                cache.setQueryData(queryKey, { pages: [], pageParams: [] });
              }
              throw error;
            }
          }
        : skipToken,
    // Navigation appends from the current cursor. A refresh starts from the
    // head and replaces the whole visible prefix atomically, even when a
    // previous search had loaded substantially more.
    getNextPageParam: (last) =>
      last.next && last.next.offset < getRequiredCount()
        ? last.next
        : undefined,
    select: ({ pages }) => {
      const last = pages.at(-1);
      if (!last) return undefined;
      const responses = pages.flatMap((page) => page.responses);
      return {
        responses,
        count: last.next ? last.accessibleCount : responses.length,
        hasMore: last.next !== undefined,
      };
    },
    // Unlisted activities do not broadcast response activity.
    refetchInterval: (query) =>
      client && query.state.status === "success"
        ? publicGatheringRefreshInterval
        : false,
    ...safeReadRetry,
  });
}

// The isolated editor preview needs a complete snapshot, not the live
// participant's current browsing window.
export function publicGatheringPreviewResponsesOptions({
  client,
  conversationSlugId,
  locale,
}: ReadScope) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    meta: { participantMethodReportSlugId: conversationSlugId },
    queryKey: [
      publicGatheringResponsesKey,
      conversationSlugId,
      headers["Accept-Language"],
      "preview",
    ],
    gcTime: 0,
    queryFn: client
      ? async ({ signal }) => {
          return await readPublicGatheringResponses({
            client,
            conversationSlugId,
            locale,
            signal,
          });
        }
      : skipToken,
    ...safeReadRetry,
  });
}

export async function readPublicGatheringResponses(
  scope: ReadScope & { client: Client; signal: AbortSignal },
) {
  const { responses } = await readGatheringWindow({
    ...scope,
    cursor: { offset: 0 },
    getRequiredCount: () => Infinity,
  });
  return responses;
}

async function readGatheringWindow({
  client,
  conversationSlugId,
  locale,
  signal,
  cursor,
  getRequiredCount,
}: ReadScope & {
  client: Client;
  signal: AbortSignal;
  cursor: GatheringCursor;
  getRequiredCount: () => number;
}) {
  const responses: PostApiV1GatheringResponsesListResponse["responses"] = [];
  let { beforeResponseId } = cursor;
  let accessibleCount: number;
  do {
    const { data } = await postApiV1GatheringResponsesList({
      client,
      body: {
        conversationSlugId,
        view: "public",
        beforeResponseId,
        limit: 100,
      },
      headers: readerLanguageHeaders(locale),
      signal,
      throwOnError: true,
    });
    throwIfAborted(signal);
    accessibleCount = data.accessibleCount;
    if (accessibleCount === 0)
      return { responses: [], accessibleCount, next: undefined };
    responses.push(
      ...data.responses.map((row) => ({
        ...row,
        answers:
          row.displayContent.status === "available" &&
          row.displayContent.sourceVersion === row.sourceVersion
            ? row.displayContent.content.answers
            : row.answers,
      })),
    );
    beforeResponseId = data.nextCursor;
  } while (
    beforeResponseId !== undefined &&
    cursor.offset + responses.length < getRequiredCount()
  );
  return {
    responses,
    accessibleCount,
    next:
      beforeResponseId === undefined
        ? undefined
        : { beforeResponseId, offset: cursor.offset + responses.length },
  };
}

export function ownGatheringResponseOptions({
  client,
  conversationSlugId,
  locale,
  getUserId,
  onSessionError,
}: ReadScope & {
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: [
      ownGatheringResponseKey,
      userId,
      conversationSlugId,
      headers["Accept-Language"],
    ],
    queryFn:
      client && userId
        ? async ({ signal }) => {
            try {
              const { data } =
                await postApiV1ConversationParticipantGatheringRead({
                  client,
                  body: { conversationSlugId },
                  headers,
                  signal,
                  throwOnError: true,
                });
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (!signal.aborted && userId === getUserId())
                onSessionError(error);
              throw error;
            }
          }
        : skipToken,
    // Private responses have no anonymous activity notification.
    refetchInterval: (query) =>
      client && userId && query.state.status === "success" ? 15000 : false,
    ...safeReadRetry,
  });
}
