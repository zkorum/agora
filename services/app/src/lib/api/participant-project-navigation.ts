import { queryOptions } from "@tanstack/svelte-query";

import { hasHttpStatus } from "./api-request-error.js";
import { boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ProjectParticipantPageNavigation } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export function participantProjectNavigationOptions({
  client,
  userId,
  guestScope,
  projectAddress,
  expectedIdentity,
  conversationSlugIds,
}: {
  client: Client | undefined;
  userId: string | undefined;
  guestScope: number | undefined;
  projectAddress: string;
  expectedIdentity: string | undefined;
  conversationSlugIds: string[];
}) {
  return queryOptions({
    queryKey: [
      "participant-project-navigation",
      userId,
      guestScope,
      projectAddress,
      expectedIdentity,
      conversationSlugIds,
    ],
    meta: userId ? { privateResultsUserId: userId } : undefined,
    enabled:
      !!client &&
      !!expectedIdentity &&
      (!!userId ||
        (guestScope !== undefined && conversationSlugIds.length > 0)),
    gcTime: 0,
    refetchOnReconnect: true,
    ...safeReadRetry,
    async queryFn({ signal }) {
      if (!client || !expectedIdentity)
        throw new Error("Missing participant project navigation inputs");
      const links = new Map<string, string>();
      try {
        const batchSize = 1_000;
        for (
          let start = 0;
          start < Math.max(1, conversationSlugIds.length);
          start += batchSize
        ) {
          const { data } = await boundedRead({
            client,
            signal,
            read: (options) =>
              postApiV1ProjectParticipantPageNavigation({
                ...options,
                cache: "no-store",
                body: {
                  projectAddress,
                  expectedIdentity,
                  conversationSlugIds: conversationSlugIds.slice(
                    start,
                    start + batchSize,
                  ),
                },
              }),
          });
          for (const match of data.matches)
            links.set(match.sourceVersion, match.conversationSlugId);
        }
      } catch (error) {
        if (!hasHttpStatus(error, [400, 401, 403, 404, 409, 410])) throw error;
        links.clear();
      }
      return links;
    },
  });
}
