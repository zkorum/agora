import {
  matchQuery,
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ProjectManagementNavigation } from "./generated/sdk.gen.js";
import type { PostApiV1ProjectManagementNavigationResponse } from "./generated/types.gen.js";
import {
  type ProjectListRead,
  projectManagementListKey,
  projectManagementNavigationKey,
  removeUnavailableProjectFromLists,
} from "./project-management-cache.js";
import { clearUnavailableProjectAccess } from "./project-management-overview.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

type Navigation = PostApiV1ProjectManagementNavigationResponse;

export function refreshPromotedNavigation({
  cache,
  userId,
  canManage,
  currentKey,
}: {
  cache: QueryClient;
  userId: string;
  canManage: (projectManagementSlugId: string) => boolean;
  currentKey?: readonly unknown[];
}) {
  for (const query of cache.getQueryCache().findAll({
    queryKey: [projectManagementNavigationKey, userId],
  })) {
    const { queryKey } = query;
    const id = queryKey[2];
    if (typeof id !== "string" || !canManage(id)) continue;
    if (currentKey && matchQuery({ queryKey: currentKey, exact: true }, query))
      continue;
    const previous = cache.getQueryData<Navigation | null>(queryKey);
    if (previous === undefined || previous?.access === "managing") continue;
    const filters = { queryKey, exact: true };
    void cache.cancelQueries(filters);
    if (!query.getObserversCount()) cache.removeQueries(filters);
    else void cache.resetQueries(filters);
  }
}

export function projectManagementNavigationOptions({
  client,
  getUserId,
  onSessionError,
  projectManagementSlugId,
  locale,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
  projectManagementSlugId: string | undefined;
  locale: Locale;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  const queryKey = [
    projectManagementNavigationKey,
    userId,
    projectManagementSlugId,
    headers["Accept-Language"],
  ];
  return queryOptions({
    queryKey,
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId && projectManagementSlugId
        ? async ({ client: cache, signal }): Promise<Navigation | null> => {
            let result: Navigation | null;
            try {
              const { data } = await postApiV1ProjectManagementNavigation({
                client,
                headers,
                body: { projectManagementSlugId },
                signal,
                throwOnError: true,
              });
              result = data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              if (!hasHttpStatus(error, [400, 401, 403, 404])) throw error;
              result = null;
            }
            signal.throwIfAborted();
            if (userId !== getUserId()) throw new SessionChangedError();
            if (result?.access !== "managing") {
              const unavailable = (id: string) =>
                id === projectManagementSlugId;
              clearUnavailableProjectAccess({
                cache,
                userId,
                unavailable,
                moderationUnavailable:
                  result === null ? unavailable : undefined,
                readingQueryKey: queryKey,
              });
            } else {
              refreshPromotedNavigation({
                cache,
                userId,
                canManage: (id) => id === projectManagementSlugId,
                currentKey: queryKey,
              });
            }
            const lists = { queryKey: [projectManagementListKey, userId] };
            const changed = cache
              .getQueriesData<ProjectListRead>(lists)
              .some(
                ([, list]) =>
                  list &&
                  typeof list !== "string" &&
                  list.projects.some(
                    (project) =>
                      project.projectManagementSlugId ===
                        projectManagementSlugId &&
                      project.access !== result?.access,
                  ),
              );
            if (changed) {
              if (result?.access === "managing")
                void cache.invalidateQueries(lists);
              else
                removeUnavailableProjectFromLists({
                  cache,
                  userId,
                  projectManagementSlugId,
                });
            }
            return result;
          }
        : skipToken,
    ...safeReadRetry,
    staleTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
}
