import {
  matchQuery,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders, boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ProjectManagementList } from "./generated/sdk.gen.js";
import type { PostApiV1ProjectManagementListResponse } from "./generated/types.gen.js";
import {
  type ProjectListRead,
  projectManagementListKey,
  reconcileTranslatedProjectLists,
} from "./project-management-cache.js";
import { refreshPromotedNavigation } from "./project-management-navigation.js";
import { clearUnavailableProjectAccess } from "./project-management-overview.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const projectManagementQueryKey = (userId: string | undefined) =>
  [projectManagementListKey, userId] as const;

export type ManagedProject =
  PostApiV1ProjectManagementListResponse["projects"][number];

export function projectManagementQueryOptions({
  client,
  userId,
  locale,
  isCurrentOwner,
  onError,
}: {
  client: Client | undefined;
  userId: string | undefined;
  locale: Locale;
  isCurrentOwner: () => boolean;
  onError: (error: unknown) => void;
}) {
  const headers = apiLanguageHeaders(locale);
  const accountKey = projectManagementQueryKey(userId);
  const queryKey = [...accountKey, headers["Accept-Language"]];
  const otherLists = {
    queryKey: accountKey,
    predicate: (query) => !matchQuery({ queryKey, exact: true }, query),
  } satisfies QueryFilters;
  return queryOptions({
    queryKey,
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ client: queryClient, signal }): Promise<ProjectListRead> => {
            try {
              const { data } = await boundedRead({
                client,
                signal,
                read: (options) =>
                  postApiV1ProjectManagementList({
                    ...options,
                    body: {},
                    headers,
                  }),
              });
              throwIfAborted(signal);
              if (!isCurrentOwner()) throw new SessionChangedError();
              // Fastify returns the complete authorized list for the account.
              const availableProjects = new Map(
                data.projects.map((project) => [
                  project.projectSlugId,
                  project,
                ]),
              );
              const canManage = (id: string) =>
                availableProjects.get(id)?.access === "managing";
              clearUnavailableProjectAccess({
                cache: queryClient,
                userId,
                unavailable: (id) => !canManage(id),
                moderationUnavailable: (id) => !availableProjects.has(id),
                revokeAll: !availableProjects.size
                  ? "both"
                  : data.projects.some(
                        (project) => project.access === "managing",
                      )
                    ? undefined
                    : "management",
              });
              refreshPromotedNavigation({
                cache: queryClient,
                userId,
                canManage,
              });
              reconcileTranslatedProjectLists({
                cache: queryClient,
                otherLists,
                availableProjects,
              });
              return data;
            } catch (error) {
              if (signal.aborted || !isCurrentOwner()) throw error;
              onError(error);
              if (hasHttpStatus(error, [401, 403])) {
                clearUnavailableProjectAccess({
                  cache: queryClient,
                  userId,
                  unavailable: () => true,
                  moderationUnavailable: () => true,
                  revokeAll: "both",
                });
                void queryClient.cancelQueries(otherLists);
                // Removing a query alone leaves its mounted observers holding
                // their last result. Notify them before dropping inactive keys.
                queryClient.setQueriesData<ProjectListRead>(
                  otherLists,
                  () => "denied",
                );
                queryClient.removeQueries({ ...otherLists, type: "inactive" });
                return "denied";
              }
              throw error;
            }
          }
        : skipToken,
    ...safeReadRetry,
    staleTime: (query) => (typeof query.state.data === "string" ? 0 : 15_000),
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
}
