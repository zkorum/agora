import {
  type InfiniteData,
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import {
  GATHERING_RESPONSE_PAGE_SIZE,
  MAX_GATHERING_WINDOW_PAGES,
} from "../../../../shared/src/gatheringLimits.js";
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
  postApiV1ConversationParticipantGatheringResponsesCheck,
  postApiV1ConversationSubmissionRead,
  postApiV1GatheringResponsesList,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantGatheringReadData,
  PostApiV1ConversationParticipantGatheringReadResponse,
  PostApiV1ConversationSubmissionReadResponse,
  PostApiV1ConversationSubmissionSaveData,
  PostApiV1GatheringResponsesListResponse,
} from "./generated/types.gen.js";
import { isTransientReadFailure, safeReadRetry } from "./safe-read-retry.js";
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
              if (hasHttpStatus(error, [401, 403, 404])) {
                retireParticipantSurvey({ cache, conversationSlugId });
                cache.removeQueries(collection);
              }
              throw error;
            }
          }
        : skipToken,
    refetchInterval: (query) =>
      query.state.status === "success" ? publicGatheringRefreshInterval : false,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}

interface GatheringCursor {
  beforeResponseId?: number;
  offset: number;
}

interface GatheringWindow {
  responses: PostApiV1GatheringResponsesListResponse["responses"];
  accessibleCount: number;
  next: GatheringCursor | undefined;
  pageVersions: string[] | undefined;
}

type CollectionRead = Pick<ReadScope, "conversationSlugId" | "locale"> & {
  client: Client;
  signal: AbortSignal;
};

export async function checkPublicGatheringWindow({
  client,
  conversationSlugId,
  locale,
  signal,
  pageVersions,
}: CollectionRead & { pageVersions: string[] | undefined }) {
  if (
    !pageVersions ||
    pageVersions.length < 2 ||
    pageVersions.length > MAX_GATHERING_WINDOW_PAGES
  )
    return undefined;
  const { data } =
    await postApiV1ConversationParticipantGatheringResponsesCheck({
      client,
      body: { conversationSlugId, pageVersions },
      headers: readerLanguageHeaders(locale),
      signal,
      throwOnError: true,
    });
  throwIfAborted(signal);
  return data.status;
}

function requestedWindow({
  cached,
  count,
}: {
  cached: GatheringWindow[] | undefined;
  count: number;
}) {
  if (!cached?.length) return undefined;
  const last = cached[cached.length - 1];
  const requiredPages = Math.ceil(
    Math.min(count, last.accessibleCount) / GATHERING_RESPONSE_PAGE_SIZE,
  );
  if (requiredPages < 2 || requiredPages > MAX_GATHERING_WINDOW_PAGES)
    return undefined;
  const pageVersions: string[] = [];
  for (const window of cached) {
    if (!window.pageVersions) return undefined;
    pageVersions.push(...window.pageVersions);
  }
  if (requiredPages !== pageVersions.length) return undefined;
  return {
    ...last,
    pageVersions,
    responses:
      cached.length === 1
        ? last.responses
        : cached.flatMap((page) => page.responses),
  };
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
              const cached =
                cache.getQueryData<InfiniteData<GatheringWindow>>(
                  queryKey,
                )?.pages;
              const page = await readGatheringWindow({
                client,
                conversationSlugId,
                locale,
                signal,
                cursor: pageParam,
                getRequiredCount,
                cached: pageParam.offset === 0 ? cached : undefined,
              });
              throwIfAborted(signal);
              if (getUserId?.() !== userId) throw new SessionChangedError();
              if (page.accessibleCount === 0) {
                // The collection can lose access before the format read succeeds.
                if (cached?.[0]?.accessibleCount)
                  retireParticipantSurvey({ cache, conversationSlugId });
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
                retireParticipantSurvey({ cache, conversationSlugId });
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
          const { responses } = await readPublicGatheringCollection({
            client,
            conversationSlugId,
            locale,
            signal,
          });
          return responses;
        }
      : skipToken,
    ...safeReadRetry,
  });
}

export async function readPublicGatheringCollection(scope: CollectionRead) {
  return await readGatheringWindow({
    ...scope,
    cursor: { offset: 0 },
    getRequiredCount: () => Infinity,
  });
}

async function readGatheringWindow({
  client,
  conversationSlugId,
  locale,
  signal,
  cursor,
  getRequiredCount,
  cached,
}: CollectionRead & {
  cursor: GatheringCursor;
  getRequiredCount: () => number;
  cached?: GatheringWindow[];
}): Promise<GatheringWindow> {
  const headers = readerLanguageHeaders(locale);
  const empty = {
    responses: [],
    accessibleCount: 0,
    next: undefined,
    pageVersions: undefined,
  };
  const previous = requestedWindow({ cached, count: getRequiredCount() });
  if (previous) {
    const status = await checkPublicGatheringWindow({
      client,
      conversationSlugId,
      locale,
      signal,
      pageVersions: previous.pageVersions,
    });
    if (status === "restricted") return empty;
    if (
      status === "current" &&
      (!previous.next || previous.next.offset >= getRequiredCount())
    )
      return previous;
  }
  const responses: PostApiV1GatheringResponsesListResponse["responses"] = [];
  let pageVersions: string[] | undefined = [];
  let { beforeResponseId } = cursor;
  let accessibleCount: number;
  do {
    const { data } = await postApiV1GatheringResponsesList({
      client,
      body: {
        conversationSlugId,
        view: "public",
        beforeResponseId,
        limit: GATHERING_RESPONSE_PAGE_SIZE,
      },
      headers,
      signal,
      throwOnError: true,
    });
    throwIfAborted(signal);
    accessibleCount = data.accessibleCount;
    if (accessibleCount === 0) return empty;
    if (data.pageVersion === undefined) pageVersions = undefined;
    else pageVersions?.push(data.pageVersion);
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
    pageVersions,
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
}: Required<ReadScope>) {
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
        ? async ({
            signal,
            queryKey,
            client: cache,
          }): Promise<PostApiV1ConversationParticipantGatheringReadResponse | null> => {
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
              if (!signal.aborted && userId === getUserId()) {
                onSessionError(error);
                if (!isTransientReadFailure(error))
                  cache.setQueryData(queryKey, null);
              }
              throw error;
            }
          }
        : skipToken,
    select: (response) => response ?? undefined,
    refetchOnReconnect: true,
    refetchInterval: (query) =>
      client && userId && query.state.status === "success" ? 15000 : false,
    ...safeReadRetry,
  });
}

export interface GatheringReview {
  latest:
    | PostApiV1ConversationSubmissionReadResponse["submissions"][number]
    | undefined;
  approvalRequired: boolean;
}

export function gatheringReviewOptions({
  client,
  conversationSlugId,
  getUserId,
  onSessionError,
}: Required<Omit<ReadScope, "locale">>) {
  const userId = getUserId();
  return queryOptions({
    queryKey: ["gathering-review", userId, conversationSlugId],
    notifyOnChangeProps: "all",
    queryFn:
      client && userId
        ? async ({
            signal,
            queryKey,
            client: cache,
          }): Promise<GatheringReview | null> => {
            try {
              const { data } = await postApiV1ConversationSubmissionRead({
                client,
                signal,
                cache: "no-store",
                throwOnError: true,
                body: { conversationSlugId, audience: "author" },
              });
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
              return {
                latest: data.submissions.at(0),
                approvalRequired: data.approvalRequired,
              };
            } catch (error) {
              if (!signal.aborted && userId === getUserId()) {
                onSessionError(error);
                if (!isTransientReadFailure(error))
                  cache.setQueryData(queryKey, null);
              }
              throw error;
            }
          }
        : skipToken,
    refetchInterval: (query) =>
      client && userId && query.state.status === "success" ? 15000 : false,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
