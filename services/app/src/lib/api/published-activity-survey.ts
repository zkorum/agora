import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationManagementSurveyGet } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export function publishedSurveyOptions({
  client,
  conversationSlugId,
  userId,
  getUserId,
  locale,
  onSessionError,
  onDenied,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  userId: string;
  getUserId: () => string | undefined;
  locale: Locale;
  onSessionError: (error: unknown) => void;
  onDenied: () => void;
}) {
  const headers = apiLanguageHeaders(locale);
  return queryOptions({
    queryKey: ["published-activity-survey", userId, conversationSlugId, locale],
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: conversationSlugId,
    },
    queryFn: client
      ? async ({ signal }) => {
          try {
            const { data } = await postApiV1ConversationManagementSurveyGet({
              client,
              headers,
              signal,
              body: { conversationSlugId },
              throwOnError: true,
            });
            throwIfAborted(signal);
            if (getUserId() !== userId) throw new SessionChangedError();
            return data;
          } catch (error) {
            if (signal.aborted || getUserId() !== userId) throw error;
            onSessionError(error);
            if (hasHttpStatus(error, [403, 404])) {
              onDenied();
              return "unavailable" as const;
            }
            throw error;
          }
        }
      : skipToken,
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
