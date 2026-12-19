import {
  matchQuery,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { httpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export interface PublishedActivityRead {
  client: Client | undefined;
  getUserId: () => string | undefined;
  conversationSlugId: string;
  locale: Locale;
  onSessionError: (error: unknown) => void;
}

export interface DeniedManagementRead {
  section: string | undefined;
  parameters: readonly (string | undefined)[];
  other: readonly unknown[];
  status: number;
}

function isUnavailable(data: unknown) {
  return (
    data === "unavailable" ||
    (typeof data === "object" &&
      data !== null &&
      "kind" in data &&
      data.kind === "unavailable")
  );
}

export function publishedManagementOptions<
  T,
  const Unavailable extends "unavailable" | { kind: "unavailable" },
>({
  scope: { client, getUserId, conversationSlugId, locale, onSessionError },
  key,
  section,
  parameters = [],
  refetchInterval = false,
  unavailable,
  deniedStatuses = [401, 403, 404],
  sharesAccess,
  read,
}: {
  scope: PublishedActivityRead;
  key: string;
  section?: string;
  parameters?: readonly (string | undefined)[];
  refetchInterval?: number | false;
  unavailable: Unavailable;
  deniedStatuses?: readonly number[];
  sharesAccess?: (denial: DeniedManagementRead) => boolean;
  read: (options: {
    client: Client;
    headers: ReturnType<typeof apiLanguageHeaders>;
    signal: AbortSignal;
    throwOnError: true;
  }) => Promise<{ data: T }>;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  const resource = [key, userId, conversationSlugId];
  if (section !== undefined) resource.push(section);
  return queryOptions({
    queryKey: [...resource, headers["Accept-Language"], ...parameters],
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId:
        section === "moderation" ? undefined : conversationSlugId,
      moderatedConversationSlugId:
        section === "moderation" ? conversationSlugId : undefined,
    },
    queryFn:
      client && userId
        ? async ({ signal, client: cache, queryKey }) => {
            function checkSession() {
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
            }
            checkSession();
            try {
              const { data } = await read({
                client,
                headers,
                signal,
                throwOnError: true,
              });
              checkSession();
              return data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              const status = httpStatus(error);
              if (status === undefined || !deniedStatuses.includes(status))
                throw error;
              checkSession();
              const filters = {
                predicate: (query) => {
                  const [otherKey, owner, slug] = query.queryKey;
                  if (
                    owner !== userId ||
                    slug !== conversationSlugId ||
                    matchQuery({ queryKey, exact: true }, query)
                  )
                    return false;
                  return sharesAccess
                    ? sharesAccess({
                        section,
                        parameters,
                        other: query.queryKey,
                        status,
                      })
                    : otherKey === key;
                },
              } satisfies QueryFilters;
              void cache.cancelQueries(filters);
              cache.setQueriesData(filters, unavailable);
              return unavailable;
            }
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: ({ state }) =>
      state.status === "success" && !isUnavailable(state.data)
        ? refetchInterval
        : false,
    ...safeReadRetry,
  });
}
