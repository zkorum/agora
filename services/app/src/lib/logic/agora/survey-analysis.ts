/** Aggregate option counts captured for one survey question at a checkpoint. */
export interface SurveyAnalysisQuestion {
  readonly id: string;
  /** An omitted version denotes the original question. */
  readonly semanticVersion?: number;
  readonly title: string;
  readonly choices: readonly string[];
  readonly counts: readonly number[];
  /** Multiple selections can make the sum of option counts exceed this number. */
  readonly respondentCount?: number;
}
