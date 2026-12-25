import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { apiLanguageHeaders, boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ProjectManagementSearch } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export function projectManagementSearchOptions({
  client,
  getUserId,
  onSessionError,
  locale,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
  locale: Locale;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: ["project-management-search", userId, headers["Accept-Language"]],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ signal }) => {
            try {
              const { data } = await boundedRead({
                client,
                signal,
                read: (options) =>
                  postApiV1ProjectManagementSearch({
                    ...options,
                    headers,
                    body: {},
                  }),
              });
              throwIfAborted(signal);
              if (getUserId() !== userId) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (!signal.aborted && getUserId() === userId)
                onSessionError(error);
              throw error;
            }
          }
        : skipToken,
    ...safeReadRetry,
    staleTime: 0,
    gcTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
}
