import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationManagementPreviewContext } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export function publishedPreviewContextOptions({
  client,
  conversationSlugId,
  userId,
  getUserId,
  locale,
  onSessionError,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  userId: string;
  getUserId: () => string | undefined;
  locale: Locale;
  onSessionError: (error: unknown) => void;
}) {
  return queryOptions({
    queryKey: ["published-preview-context", userId, conversationSlugId, locale],
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: conversationSlugId,
    },
    gcTime: 0,
    ...safeReadRetry,
    queryFn: client
      ? async ({ signal }) => {
          try {
            const { data } =
              await postApiV1ConversationManagementPreviewContext({
                client,
                signal,
                headers: apiLanguageHeaders(locale),
                body: { conversationSlugId },
                throwOnError: true,
              });
            throwIfAborted(signal);
            if (userId !== getUserId()) throw new SessionChangedError();
            return data;
          } catch (error) {
            if (signal.aborted || userId !== getUserId()) throw error;
            onSessionError(error);
            if (hasHttpStatus(error, [401, 403, 404])) return null;
            throw error;
          }
        }
      : skipToken,
  });
}
