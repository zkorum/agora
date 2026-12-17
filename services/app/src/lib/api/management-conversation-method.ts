import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationManagementResolve } from "./generated/sdk.gen.js";
import type { PostApiV1ConversationManagementResolveData } from "./generated/types.gen.js";
import {
  managementMethodKey,
  retireActivityRead,
  watchProjectAccess,
} from "./management-activity-cache.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export function managementConversationMethodOptions({
  client,
  getUserId,
  body,
  onSessionError,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  body: PostApiV1ConversationManagementResolveData["body"];
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  const moderation = body.section === "moderation";
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: moderation
        ? undefined
        : body.conversationSlugId,
      moderatedConversationSlugId: moderation
        ? body.conversationSlugId
        : undefined,
    },
    queryKey: [
      managementMethodKey,
      userId,
      body.conversationSlugId,
      body.section,
    ],
    staleTime: 0,
    ...safeReadRetry,
    queryFn:
      !userId || !client
        ? skipToken
        : async ({ signal, client: cache, queryKey }) => {
            const access = watchProjectAccess({ cache, userId, moderation });
            try {
              const { data } = await postApiV1ConversationManagementResolve({
                client,
                body,
                signal,
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (getUserId() !== userId) throw new SessionChangedError();
              return access.revoked(data.projectSlugId)
                ? ("unavailable" as const)
                : data;
            } catch (error) {
              if (signal.aborted || getUserId() !== userId) throw error;
              onSessionError(error);
              if (!hasHttpStatus(error, [400, 401, 403, 404, 410])) throw error;
              // A direct bookmark can be denied while the project list is
              // offline. Retire this activity's dependent reads now, before
              // the method result loses its link to the project.
              const queries = cache.getQueryCache();
              const current = queries.find({ queryKey, exact: true });
              for (const query of queries.findAll({
                predicate: ({ meta }) =>
                  meta?.privateResultsUserId === userId &&
                  (moderation
                    ? meta.moderatedConversationSlugId
                    : meta.managedConversationSlugId) ===
                    body.conversationSlugId,
              })) {
                if (query === current) continue;
                retireActivityRead({ cache, query });
              }
              return "unavailable" as const;
            } finally {
              access.finish();
            }
          },
    select: (data) => (data === "unavailable" ? data : data.method),
  });
}
