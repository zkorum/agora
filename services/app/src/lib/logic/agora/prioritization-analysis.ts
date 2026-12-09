import type { PluralCoverage } from "../../../../../shared/src/types/pluralCoverage.js";
import type { RankingMode } from "../../../../../shared/src/types/zod.js";
import type { RankingConfig, RankingSource } from "./plural-voting.js";
import type { MappingGroupSolution } from "./polis-analysis.js";
import type { PrioritizationMethod } from "./prioritization-method.js";
import type { QvAllocationRow } from "./qv-allocation.js";
import type { SurveyObservation } from "./survey-observations.js";

export interface PrioritizationAnalysisItem {
  readonly id: string;
  readonly content: string;
}

/** A single item can receive QV votes, but cannot be compared with itself. */
export function hasPrioritizationResultItems({
  method,
  itemCount,
}: {
  method: PrioritizationMethod;
  itemCount: number;
}): boolean {
  return itemCount >= (method === "qv" ? 1 : 2);
}

export interface ComparisonRankingItem extends PrioritizationAnalysisItem {
  /** Normalized Solidago score on a fixed scale, absent when unscored. */
  readonly score?: number;
}

export interface ComparisonAnalysisCounts {
  readonly participantCount: number;
  readonly comparisonCount: number | undefined;
  /** Before ranking filters, at this same checkpoint. */
  readonly totalParticipantCount?: number;
  readonly totalComparisonCount?: number;
  /** Captured with the ranking, independently of later survey edits. */
  readonly requiresSurveyCompletion?: boolean;
}

export interface ComparisonAnalysisSnapshot extends ComparisonAnalysisCounts {
  readonly statementCount: number;
  readonly communityRanking: readonly ComparisonRankingItem[];
  /** Public disclosure rules apply to both audiences' compact summaries. */
  readonly survey: readonly SurveyObservation[];
  readonly facilitatorSurvey?: readonly SurveyObservation[];
}

export interface ComparisonAnalysis {
  readonly method: RankingMode;
  /** Publish a new immutable frame for live updates; a paused reader retains its frame. */
  readonly current: ComparisonAnalysisSnapshot;
  /** Oldest first; identifiers and rankings belong to this method. */
  readonly checkpoints: readonly {
    readonly id: number;
    readonly day: string;
    readonly name: string;
    readonly reason: string;
    readonly snapshot: ComparisonAnalysisSnapshot;
  }[];
}

export interface QvAnalysisItem extends PrioritizationAnalysisItem {
  readonly rank: number;
  readonly netUnits: number;
}

export interface QvCommunityRankingItem extends QvAnalysisItem {
  readonly supportUnits: number;
  readonly oppositionUnits: number;
}

export interface AdjustedRankingItem extends QvCommunityRankingItem {
  readonly adjustedScore: number;
}

export interface PublishedPluralRanking {
  readonly id: string;
  readonly label: string;
  readonly status: "available";
  readonly sources: readonly {
    readonly kind: RankingSource["kind"];
    readonly title: string | undefined;
    readonly reference?: RankingSource;
    readonly originTitle?: string;
    readonly mappingInput?: {
      mode: "closing" | "live";
      groupCount: number;
      solution?: MappingGroupSolution;
    };
  }[];
  /** Publication-safe metadata from the calculation, never inferred from today's source catalog. */
  readonly coverage: PluralCoverage;
  readonly rows: readonly AdjustedRankingItem[];
}
type PluralRankingResult =
  | PublishedPluralRanking
  | {
      readonly id: string;
      readonly label: string;
      readonly status: "notCalculated";
    };

export interface QvRankingOptions {
  readonly configuredDefaultId: string;
  readonly effectiveDefaultId: string;
  /** Raw is always offered alongside these configured plural options. */
  readonly plural: readonly PluralRankingResult[];
}
export function rawRankingOptions(): QvRankingOptions {
  return { configuredDefaultId: "raw", effectiveDefaultId: "raw", plural: [] };
}
export function uncalculatedQvRankingOptions(
  config: RankingConfig | undefined,
): QvRankingOptions {
  if (!config?.enabled || !config.options.length) return rawRankingOptions();
  return {
    configuredDefaultId: config.defaultOptionId,
    effectiveDefaultId: "raw",
    plural: config.options.map(({ id, label }) => ({
      id,
      label,
      status: "notCalculated",
    })),
  };
}

export function rankQvItems<Item extends Omit<QvAnalysisItem, "rank">>(
  items: readonly Item[],
): readonly (Item & { readonly rank: number })[] {
  const sorted = [...items].sort((a, b) => b.netUnits - a.netUnits);
  let rank = 0;
  return sorted.map((item, index) => {
    if (item.netUnits !== sorted[index - 1]?.netUnits) rank = index + 1;
    return { ...item, rank };
  });
}

export function personalQvRanking(
  rows: readonly QvAllocationRow[],
): readonly QvAnalysisItem[] {
  return rankQvItems(
    rows
      .filter(({ votes }) => votes !== 0)
      .map(({ id, content, votes }) => ({
        id,
        content,
        netUnits: votes,
      })),
  );
}

export interface QvAnalysis {
  readonly method: "qv";
  readonly allowOpposition: boolean;
  readonly rankingOptions: QvRankingOptions;
  /** Only a published result has counts. No result is different from zero ballots. */
  readonly tally:
    | {
        readonly participantCount: number;
        readonly rows: readonly QvCommunityRankingItem[];
      }
    | undefined;
  readonly survey: readonly SurveyObservation[];
  readonly facilitatorSurvey?: readonly SurveyObservation[];
}

/** A ready analysis frame. Loading, acquisition and refresh belong to the caller. */
export type PrioritizationAnalysis = ComparisonAnalysis | QvAnalysis;
