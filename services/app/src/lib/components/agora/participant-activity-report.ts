import type { CreateQueryResult } from "@tanstack/svelte-query";

import { showReadRetry } from "#lib/api/safe-read-retry.js";
import {
  type PrioritizationAnalysis,
  type QvRankingOptions,
  rawRankingOptions,
} from "$logic/agora/prioritization-analysis.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";

import type { ParticipantActivityReport } from "./view-types.js";

// Include the initial server render, but not a paused request or a manual retry.
export function isInitialReportRead(
  query: Pick<CreateQueryResult, "isPending" | "isPaused" | "isFetched">,
) {
  return query.isPending && !query.isPaused && !query.isFetched;
}

// One control for the current frame. Never retry a disabled checkpoint or
// replace a successful live read just because the labels failed.
export function reportReadRetry(queries: readonly CreateQueryResult[]) {
  const failed = queries.filter(
    (query) => query.isEnabled && showReadRetry(query),
  );
  if (!failed.length) return;
  return {
    loading: failed.some((query) => query.isFetching),
    retry() {
      for (const query of failed) void query.refetch({ cancelRefetch: false });
    },
  };
}

export function prioritizationReport({
  method,
  allowOpposition,
  data,
  rankingOptions,
}: {
  method: PrioritizationMethod | undefined;
  allowOpposition: boolean;
  data?: PrioritizationAnalysis;
  rankingOptions?: QvRankingOptions;
}): Extract<ParticipantActivityReport, { kind: "prioritizing" }> | undefined {
  if (!method) return undefined;
  return {
    kind: "prioritizing",
    data:
      data?.method === method
        ? data
        : method === "qv"
          ? {
              method,
              allowOpposition,
              tally: undefined,
              rankingOptions: rankingOptions ?? rawRankingOptions(),
              survey: [],
            }
          : { method },
  };
}
