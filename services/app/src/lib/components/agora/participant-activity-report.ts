import type { CreateQueryResult } from "@tanstack/svelte-query";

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
