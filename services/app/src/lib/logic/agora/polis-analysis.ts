import type { StatementIdentity } from "./statement-identity.js";
import type { SurveyAnalysisQuestion } from "./survey-analysis.js";

/** Public group presentation only: never copy myGroupId, votes or survey cells. */
export interface MappingGroupSolution {
  readonly checkpointName?: string;
  readonly groups: readonly Pick<
    PolisOpinionGroup,
    "id" | "name" | "participantCount"
  >[];
  readonly participantCount: number;
}

/** Aggregate results for one audience. No vote is the remainder of its participant count. */
export interface PolisVotes {
  readonly agree: number;
  readonly disagree: number;
  readonly pass: number;
}

export interface PolisOpinion {
  readonly identity: StatementIdentity;
  readonly id: string;
  readonly text: string;
  readonly edited?: boolean;
  readonly votes: PolisVotes;
}

export type PolisOutcome = "approved" | "rejected" | "divisive";

/** Disjoint lists in rank order. Summaries use only qualified statements; details show both lists. */
export interface PolisOutcomeRanking {
  readonly qualifiedOpinionIds: readonly string[];
  readonly lowerRankedOpinionIds: readonly string[];
}

export interface PolisOpinionGroup {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly participantCount: number;
  readonly representativeOpinionIds: readonly string[];
  readonly votes: Readonly<Partial<Record<string, PolisVotes>>>;
  readonly surveyCounts: Readonly<Partial<Record<string, readonly number[]>>>;
}

export interface PolisGroupCandidate {
  readonly count: number;
  readonly overall: number;
  readonly clarity: number;
  readonly balance: number;
  readonly reason: string;
  readonly groups: readonly PolisOpinionGroup[];
  /** Each solution ranks cross-group consensus and divisiveness independently. */
  readonly outcomes: Readonly<Record<PolisOutcome, PolisOutcomeRanking>>;
  readonly myGroupId?: string;
}

export type PolisGroupCountView = "facilitator_preference" | "auto" | number;

export interface PolisAnalysisCounts {
  readonly participantCount: number;
  readonly voteCount: number;
  /** Before eligibility filters, at this same checkpoint. Older reports may omit these. */
  readonly totalParticipantCount?: number;
  readonly totalVoteCount?: number;
  /** Whether survey completion was an eligibility rule when the frame was captured. */
  readonly requiresSurveyCompletion?: boolean;
}

export interface PolisAnalysisSnapshot extends PolisAnalysisCounts {
  /** Ranked best first for Auto; group IDs and membership belong to this solution. */
  readonly candidates: readonly PolisGroupCandidate[];
  readonly opinions: readonly PolisOpinion[];
  readonly survey: readonly SurveyAnalysisQuestion[];
}

export interface PolisAnalysisCheckpoint {
  readonly id: string;
  readonly day: string;
  readonly name: string;
  readonly reason: string;
  readonly snapshot: PolisAnalysisSnapshot;
}

export interface PolisAnalysis {
  readonly current: PolisAnalysisSnapshot;
  /** Oldest first. Live updates can replace current without changing a historical selection. */
  readonly checkpoints: readonly PolisAnalysisCheckpoint[];
}
