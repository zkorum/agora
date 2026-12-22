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

export function reportReadRetry(
  queries: readonly (
    CreateQueryResult | { manual: CreateQueryResult | undefined }
  )[],
) {
  const failed: CreateQueryResult[] = [];
  for (const entry of queries) {
    const query = "manual" in entry ? entry.manual : entry.isEnabled && entry;
    if (query && showReadRetry(query)) failed.push(query);
  }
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
