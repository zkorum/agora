import type { QueryClient, QueryKey } from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";

// Keys start with the collection and its reader. Denial applies to all
// filters and languages, including pages that aren't currently mounted.
export async function readPrivatePage<T>({
  client,
  queryKey,
  signal,
  read,
}: {
  client: QueryClient;
  queryKey: QueryKey;
  signal: AbortSignal;
  read: () => Promise<T>;
}): Promise<T> {
  try {
    const data = await read();
    throwIfAborted(signal);
    return data;
  } catch (error) {
    if (
      !signal.aborted &&
      error instanceof Error &&
      hasHttpStatus(error, [401, 403])
    ) {
      const queries = client.getQueryCache();
      const current = queries.find({ queryKey, exact: true });
      for (const query of queries.findAll({ queryKey: queryKey.slice(0, 2) })) {
        if (query !== current) void query.cancel({ silent: true });
        // Keeping data behind an error flag would reveal it again if the
        // next refresh failed with a network error instead of a denial.
        query.setState({
          data: undefined,
          dataUpdatedAt: 0,
          error,
          status: "error",
          fetchStatus: "idle",
        });
      }
    }
    throw error;
  }
}
