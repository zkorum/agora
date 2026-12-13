import {
  type InfiniteData,
  infiniteQueryOptions,
  matchQuery,
  type QueryClient,
  type QueryFilters,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ProjectManagementOverview } from "./generated/sdk.gen.js";
import type { PostApiV1ProjectManagementOverviewResponse } from "./generated/types.gen.js";
import { clearUnavailableLinkedProjects } from "./linked-draft.js";
import { clearUnavailableActivities } from "./management-activity-cache.js";
import { clearUnavailableEmailUpdates } from "./project-email-update.js";
import {
  clearCachedManagementOverviews,
  clearCachedManagementSettings,
  clearCachedProjectConversationOrders,
  clearUnavailableNavigation,
  clearUnavailableProjectOwnership,
  projectConversationOrderKey,
  projectManagementNavigationKey,
  projectManagementSettingsKey,
  removeUnavailableProjectFromLists,
} from "./project-management-cache.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

type Overview = PostApiV1ProjectManagementOverviewResponse;
type Cursor = Overview["nextCursor"];

function firstPageCursor(): Cursor {
  return undefined;
}

export const projectManagementOverviewKey = "project-management-overview";

// Use the same boundary for list omissions, bookmark denials and membership
// changes. A downgrade can end management without ending moderation.
export function clearUnavailableProjectAccess({
  cache,
  userId,
  unavailable,
  moderationUnavailable,
  revokeAll,
  readingQueryKey,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: (projectManagementSlugId: string) => boolean;
  moderationUnavailable?: (projectManagementSlugId: string) => boolean;
  revokeAll?: "management" | "both";
  readingQueryKey?: readonly unknown[];
}) {
  const scope = { cache, userId, unavailable };
  clearUnavailableActivities({ ...scope, moderationUnavailable, revokeAll });
  clearUnavailableLinkedProjects(scope);
  clearUnavailableProjectOwnership(scope);
  clearUnavailableEmailUpdates(scope);
  const filters = (key: string): QueryFilters => ({
    queryKey: [key, userId],
    predicate: (query) => {
      const id = query.queryKey[2];
      return (
        typeof id === "string" &&
        unavailable(id) &&
        (!readingQueryKey ||
          !matchQuery({ queryKey: readingQueryKey, exact: true }, query))
      );
    },
  });
  clearCachedManagementOverviews({
    cache,
    filters: filters(projectManagementOverviewKey),
  });
  clearCachedManagementSettings({
    cache,
    filters: filters(projectManagementSettingsKey),
  });
  clearCachedProjectConversationOrders({
    cache,
    filters: filters(projectConversationOrderKey),
  });
  clearUnavailableNavigation({
    cache,
    filters: filters(projectManagementNavigationKey),
    moderationUnavailable,
  });
}

export function isProjectManagementUnavailable({
  error,
  firstPage,
}: {
  error: unknown;
  firstPage: boolean;
}) {
  return (
    hasHttpStatus(error, [401, 403, 404]) ||
    // A rejected continuation cursor does not invalidate authorized cards.
    (firstPage && hasHttpStatus(error, 400))
  );
}

export function projectManagementOverviewOptions({
  client,
  getUserId,
  onSessionError,
  projectManagementSlugId,
  locale,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
  projectManagementSlugId: string;
  locale: Locale;
}) {
  const userId = getUserId();
  const projectKey = [
    projectManagementOverviewKey,
    userId,
    projectManagementSlugId,
  ];
  const headers = apiLanguageHeaders(locale);
  const queryKey = [...projectKey, headers["Accept-Language"]];
  return infiniteQueryOptions({
    queryKey,
    meta: { privateResultsUserId: userId },
    initialPageParam: firstPageCursor(),
    queryFn:
      client && userId
        ? async ({ client: cache, signal, pageParam }): Promise<Overview> => {
            try {
              const { data } = await postApiV1ProjectManagementOverview({
                client,
                headers,
                body: { projectManagementSlugId, before: pageParam },
                signal,
                throwOnError: true,
              });
              if (userId !== getUserId()) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              if (
                isProjectManagementUnavailable({
                  error,
                  firstPage: pageParam === undefined,
                })
              ) {
                clearUnavailableProjectAccess({
                  cache,
                  userId,
                  unavailable: (id) => id === projectManagementSlugId,
                  readingQueryKey: queryKey,
                });
                cache.setQueryData<InfiniteData<Overview, Cursor>>(queryKey, {
                  pages: [],
                  pageParams: [],
                });
                removeUnavailableProjectFromLists({
                  cache,
                  userId,
                  projectManagementSlugId,
                });
              }
              throw error;
            }
          }
        : skipToken,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: 15_000,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    ...safeReadRetry,
  });
}
