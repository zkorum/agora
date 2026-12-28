import { queryOptions } from "@tanstack/svelte-query";

import { hasHttpStatus } from "./api-request-error.js";
import { boundedRead, type SdkRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationIndexing,
  postApiV1OpinionFetchCommentStatsByConversation,
} from "./generated/sdk.gen.js";
import { readUncachedOutcome } from "./safe-read-retry.js";

export function publicPolisCountsOptions({
  client,
  conversationSlugId,
}: {
  client: Client;
  conversationSlugId: string;
}) {
  return queryOptions({
    queryKey: ["public-polis-counts", conversationSlugId],
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    networkMode: "always",
    retry: false,
    async queryFn({ signal }) {
      const body = { conversationSlugId };
      function readWithRetry<T>(read: SdkRead<T>) {
        return readUncachedOutcome({
          signal,
          read: () => boundedRead({ client, signal, read }),
        });
      }
      const [listing, stats] = await Promise.allSettled([
        readWithRetry((options) =>
          postApiV1ConversationIndexing({ ...options, body }),
        ),
        readWithRetry((options) =>
          postApiV1OpinionFetchCommentStatsByConversation({ ...options, body }),
        ),
      ]);
      if (
        (listing.status === "fulfilled" && !listing.value.data.isIndexed) ||
        [listing, stats].some(
          (result) =>
            result.status === "rejected" &&
            hasHttpStatus(result.reason, [400, 401, 403, 404, 410]),
        )
      )
        return { kind: "unavailable" } as const;
      if (listing.status === "rejected") throw listing.reason;
      if (stats.status === "rejected") throw stats.reason;
      const { participantCount, voteCount } = stats.value.data;
      return { kind: "available", participantCount, voteCount } as const;
    },
  });
}
