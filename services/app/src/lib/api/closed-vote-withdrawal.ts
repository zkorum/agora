import { queryOptions } from "@tanstack/svelte-query";

import type { Client } from "./generated/client/index.js";
import { postApiV1VoteWithdrawStatus } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { boundedBallotRequest } from "./write-recovery.js";

export function withdrawalStatusOptions({
  client,
  conversationSlugId,
  queryKey,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  queryKey: readonly unknown[];
}) {
  return queryOptions({
    queryKey,
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: "always",
    queryFn: async ({ signal }) => {
      if (!client) throw new Error("Missing withdrawal reader");
      const { data } = await boundedBallotRequest({
        signal,
        request: (signal) =>
          postApiV1VoteWithdrawStatus({
            client,
            body: { conversationSlugId },
            signal,
            cache: "no-store",
            throwOnError: true,
          }),
      });
      return data;
    },
    // Closing first seals the vote buffer; the final Analysis may arrive later.
    refetchInterval: ({ state }) =>
      state.status === "success" &&
      !state.data?.available &&
      state.dataUpdateCount < 6
        ? 1000 * state.dataUpdateCount
        : false,
  });
}
