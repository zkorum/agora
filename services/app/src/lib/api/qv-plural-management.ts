import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import {
  refreshActivityReports,
  refreshConversationPages,
} from "./activity-report-cache.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import { refreshDraftOverview } from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementActivityOutcome,
  postApiV1ConversationManagementQvPluralGet,
  postApiV1ConversationManagementQvPluralSave,
  postApiV1ConversationManagementQvPluralSubmit,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementQvPluralGetResponse,
  PostApiV1ConversationManagementQvPluralSaveData,
  PostApiV1ConversationManagementQvPluralSubmitData,
} from "./generated/types.gen.js";
import { type publishedQvSetupOptions, qvResultsKey } from "./published-qv.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";
import { boundedBallotRequest, confirmWrite } from "./write-recovery.js";

export type QvPluralConfiguration =
  PostApiV1ConversationManagementQvPluralGetResponse;
export type QvPluralSave =
  PostApiV1ConversationManagementQvPluralSaveData["body"];
type QvPluralSubmit = PostApiV1ConversationManagementQvPluralSubmitData["body"];
type ManagementKey = readonly ["qv-plural-management", string, string, string];

export type QvPluralReceipt = Pick<
  QvPluralSave,
  "conversationSlugId" | "saveId" | "closeMappingSlugIds"
>;

export async function confirmQvPluralSave({
  client,
  attempt,
  signal,
  active,
  onReadError,
}: {
  client: Client;
  attempt:
    | { kind: "save"; body: QvPluralSave }
    | { kind: "check"; body: QvPluralReceipt };
  signal: AbortSignal;
  active: () => boolean;
  onReadError: (error: unknown) => void;
}) {
  const { conversationSlugId, saveId } = attempt.body;
  let configuration: QvPluralConfiguration | undefined;
  const saved = await confirmWrite({
    signal,
    onReadError,
    write:
      attempt.kind === "save"
        ? async () => {
            const { data } = await boundedBallotRequest({
              signal,
              request: (signal) =>
                postApiV1ConversationManagementQvPluralSave({
                  client,
                  signal,
                  body: attempt.body,
                  throwOnError: true,
                }),
            });
            configuration = data;
          }
        : undefined,
    read: async () => {
      if (!active()) throw new SessionChangedError();
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          postApiV1ConversationManagementActivityOutcome({
            client,
            signal,
            body: { conversationSlugId, saveId },
            cache: "no-store",
            throwOnError: true,
          }),
      });
      return data.saved;
    },
  });
  return { saved, configuration };
}

export function refreshPluralMappings({
  cache,
  setupKey,
  slugs,
  userId,
}: {
  cache: QueryClient;
  setupKey: ReturnType<typeof publishedQvSetupOptions>["queryKey"];
  slugs: readonly string[];
  userId: string;
}) {
  if (!slugs.length) return;
  // A receipt proves closure at save time, not the current lifecycle state.
  const setup = cache.getQueryData(setupKey);
  if (typeof setup === "object")
    refreshDraftOverview({
      cache,
      userId,
      projectSlugId: setup.projectSlugId,
    });
  void refreshConversationPages({ cache, conversationSlugIds: slugs });
  for (const conversationSlugId of slugs) {
    void cache.invalidateQueries({
      predicate: ({ meta }) =>
        meta?.managedConversationSlugId === conversationSlugId &&
        meta.privateResultsUserId === userId,
    });
    void refreshActivityReports({
      cache,
      conversationSlugId,
      method: "mapping",
      mode: "invalidate",
    });
  }
}

export async function submitQvPlural({
  client,
  body,
}: {
  client: Client;
  body: QvPluralSubmit;
}) {
  const { data } = await postApiV1ConversationManagementQvPluralSubmit({
    client,
    body,
    throwOnError: true,
  });
  return data;
}

export function qvPluralUnavailable(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

export async function markQvPluralUnavailable({
  cache,
  queryKey,
  excludeCurrentRead = false,
}: {
  cache: QueryClient;
  queryKey: ManagementKey;
  excludeCurrentRead?: boolean;
}) {
  const filters = {
    queryKey: queryKey.slice(0, 3),
    predicate: (query) =>
      !excludeCurrentRead || query.queryKey[3] !== queryKey[3],
  } satisfies QueryFilters;
  await cache.cancelQueries(filters);
  cache.setQueriesData(filters, "unavailable");
}

export function invalidateQvPluralResults({
  cache,
  conversationSlugId,
}: {
  cache: QueryClient;
  conversationSlugId: string;
}) {
  void cache.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === qvResultsKey && queryKey[2] === conversationSlugId,
  });
}

export function qvPluralManagementOptions({
  client,
  userId,
  getUserId,
  conversationSlugId,
  locale,
  onSessionError,
}: {
  client: Client | undefined;
  userId: string;
  getUserId: () => string | undefined;
  conversationSlugId: string;
  locale: Locale;
  onSessionError: (error: unknown) => void;
}) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: conversationSlugId,
    },
    queryKey: [
      "qv-plural-management",
      userId,
      conversationSlugId,
      headers["Accept-Language"],
    ] as const satisfies ManagementKey,
    queryFn:
      client && userId === getUserId()
        ? async ({ signal, client: cache, queryKey }) => {
            try {
              const { data } = await postApiV1ConversationManagementQvPluralGet(
                {
                  client,
                  headers,
                  signal,
                  body: { conversationSlugId },
                  throwOnError: true,
                },
              );
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
              if (data.batchStatus === "ready") {
                const previous = cache.getQueryData<
                  QvPluralConfiguration | "unavailable"
                >(queryKey);
                if (
                  previous === undefined ||
                  previous === "unavailable" ||
                  previous.batchStatus !== "ready" ||
                  previous.latestRequestId !== data.latestRequestId
                )
                  invalidateQvPluralResults({ cache, conversationSlugId });
              }
              return data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              if (qvPluralUnavailable(error)) {
                await markQvPluralUnavailable({
                  cache,
                  queryKey,
                  excludeCurrentRead: true,
                });
                return "unavailable" as const;
              }
              throw error;
            }
          }
        : skipToken,
    staleTime: 0,
    ...safeReadRetry,
    refetchInterval: ({ state }) =>
      state.status === "success" &&
      state.data &&
      state.data !== "unavailable" &&
      state.data.batchStatus === "queued"
        ? 3000
        : false,
  });
}
