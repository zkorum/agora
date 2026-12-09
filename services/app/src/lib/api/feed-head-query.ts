import { queryOptions } from "@tanstack/svelte-query";

import { fetchFeedHead } from "./fetch-feed-head.js";
import type { Client } from "./generated/client/index.js";
import { safeReadRetry } from "./safe-read-retry.js";

export function feedHeadQueryOptions({ client }: { client: Client }) {
  return queryOptions({
    queryKey: ["feed-head", "anonymous", "new"],
    queryFn: ({ signal }) =>
      fetchFeedHead({ client, sortAlgorithm: "new", signal }),
    ...safeReadRetry,
  });
}
