import {
  type PrioritizationAnalysis,
  type QvRankingOptions,
  rawRankingOptions,
} from "$logic/agora/prioritization-analysis.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";

import type { ParticipantActivityReport } from "./view-types.js";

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
