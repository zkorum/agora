import {
  matchQuery,
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import type {
  PostApiV1ConversationDraftComparisonsResolveResponse,
  PostApiV1ConversationDraftGatheringResolveResponse,
  PostApiV1ConversationDraftMappingResolveResponse,
  PostApiV1ConversationDraftQvResolveResponse,
} from "./generated/types.gen.js";
import { linkedSourceCatalogKey } from "./linked-draft.js";
import { watchProjectAccess } from "./management-activity-cache.js";
import { projectManagementNavigationKey } from "./project-management-cache.js";
import { projectManagementOverviewKey } from "./project-management-overview.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

interface ResolutionByKey {
  "prioritizing-draft":
    | PostApiV1ConversationDraftComparisonsResolveResponse
    | PostApiV1ConversationDraftQvResolveResponse;
  "gathering-draft": PostApiV1ConversationDraftGatheringResolveResponse;
  "mapping-draft": PostApiV1ConversationDraftMappingResolveResponse;
}
export type DraftResolution = ResolutionByKey[keyof ResolutionByKey];

export interface DraftRead {
  client: Client | undefined;
  getUserId: () => string | undefined;
  draftSlugId: string;
  locale: Locale;
  onSessionError: (error: unknown) => void;
  onUnavailable?: () => void;
}

export interface DraftWrite {
  client: Client;
  cache: QueryClient;
  getUserId: () => string | undefined;
}

export function refreshDraftOverview({
  cache,
  userId,
  projectSlugId,
}: {
  cache: QueryClient;
  userId: string;
  projectSlugId: string;
}) {
  void cache.invalidateQueries({
    queryKey: [projectManagementNavigationKey, userId, projectSlugId],
  });
  void cache.invalidateQueries({
    queryKey: [projectManagementOverviewKey, userId, projectSlugId],
  });
  void cache.invalidateQueries({
    queryKey: [linkedSourceCatalogKey, userId, projectSlugId],
  });
}

export function cacheSavedDraft<K extends keyof ResolutionByKey>({
  cache,
  userId,
  key,
  draft,
}: {
  cache: QueryClient;
  userId: string;
  key: K;
  draft: Extract<ResolutionByKey[K], { kind: "draft" }>["draft"];
}) {
  // Let pending authorization reads finish: a later denial supersedes this save.
  cache.setQueriesData<ResolutionByKey[K]>(
    { queryKey: [key, userId, draft.draftSlugId] },
    (current) =>
      // Only a consecutive Setup-only save can reuse that snapshot's Settings.
      current?.kind === "draft" && current.draft.revision + 1 === draft.revision
        ? { ...current, draft }
        : current,
  );
  refreshDraftOverview({
    cache,
    userId,
    projectSlugId: draft.projectSlugId,
  });
}

export function clearUnavailableDraftReads({
  cache,
  filters,
}: {
  cache: QueryClient;
  filters: QueryFilters;
}) {
  void cache.cancelQueries(filters);
  cache.setQueriesData(filters, { kind: "unavailable" });
}

export function mappingDraftPreviewKey({
  userId,
  draftSlugId,
}: {
  userId: string | undefined;
  draftSlugId: string;
}) {
  return ["mapping-draft", userId, "practice-preview", draftSlugId];
}

export function draftQuery<K extends keyof ResolutionByKey>({
  key,
  resolve,
  scope: {
    client,
    getUserId,
    draftSlugId,
    locale,
    onSessionError,
    onUnavailable,
  },
  sharePublishedOutcome = true,
}: {
  key: K;
  resolve: (
    options: {
      client: Client;
      body: { draftSlugId: string };
      headers: ReturnType<typeof apiLanguageHeaders>;
      signal: AbortSignal;
      throwOnError: true;
    },
    previous: ResolutionByKey[K] | undefined,
  ) => Promise<{ data: ResolutionByKey[K] }>;
  scope: DraftRead;
  sharePublishedOutcome?: boolean;
}) {
  type Resolution = ResolutionByKey[K];
  const userId = getUserId();
  const resource = [key, userId, draftSlugId];
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: [...resource, headers["Accept-Language"]],
    meta: { privateResultsUserId: userId, managedDraftSlugId: draftSlugId },
    queryFn:
      client && userId
        ? async ({ signal, queryKey, client: cache }): Promise<Resolution> => {
            if (userId !== getUserId()) throw new SessionChangedError();
            const access = watchProjectAccess({ cache, userId });
            let result: Resolution;
            try {
              const { data } = await resolve(
                {
                  client,
                  body: { draftSlugId },
                  headers,
                  signal,
                  throwOnError: true,
                },
                cache.getQueryData<Resolution>(queryKey),
              );
              if (
                data.kind === "draft" &&
                data.draft.draftSlugId !== draftSlugId
              )
                throw new ApiRequestError({ kind: "invalid-response" });
              result =
                data.kind === "draft" &&
                access.revoked(data.draft.projectSlugId)
                  ? { kind: "unavailable" }
                  : data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              const unavailable =
                key === "mapping-draft"
                  ? [400, 401, 403, 404]
                  : [401, 403, 404];
              if (!hasHttpStatus(error, unavailable)) throw error;
              result = { kind: "unavailable" };
            } finally {
              access.finish();
            }
            if (key === "mapping-draft" && signal.aborted)
              throw new SessionChangedError();
            throwIfAborted(signal);
            if (userId !== getUserId()) throw new SessionChangedError();

            if (result.kind === "draft") {
              // A read begun before a confirmed save may finish after it.
              const confirmed = cache.getQueryData<Resolution>(queryKey);
              if (confirmed?.kind === "published") return confirmed;
              if (
                confirmed?.kind === "draft" &&
                confirmed.draft.revision > result.draft.revision
              )
                return confirmed;
              return result;
            }

            // A publication check can share the editor's language. Exclude
            // only the exact read that is currently settling.
            const filters: QueryFilters = {
              queryKey: resource,
              predicate: (query) =>
                !matchQuery({ queryKey, exact: true }, query),
            };
            if (key === "mapping-draft") {
              if (result.kind === "published" && !sharePublishedOutcome)
                return result;
              clearUnavailableDraftReads({
                cache,
                filters: {
                  queryKey: mappingDraftPreviewKey({ userId, draftSlugId }),
                },
              });
              void cache.cancelQueries(filters);
              cache.setQueriesData<Resolution>(filters, result);
            } else if (
              result.kind === "unavailable" ||
              (result.kind === "discarded" && key !== "prioritizing-draft")
            ) {
              onUnavailable?.();
              clearUnavailableDraftReads({ cache, filters });
            }
            return result;
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
