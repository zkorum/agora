interface QuestionPin {
  questionId: string;
  version: number;
}

export type RankingSource =
  | ({ kind: "projectSurvey" | "activitySurvey" } & QuestionPin)
  | ({ kind: "linkedMappingSurvey"; conversationId: string } & QuestionPin)
  | { kind: "mapping"; conversationId: string };

function rankingSourceIdentity(source: RankingSource): string {
  if (source.kind === "linkedMappingSurvey")
    return `${source.kind}:${source.conversationId.toLowerCase()}:${source.questionId.toLowerCase()}`;
  const id =
    source.kind === "mapping" ? source.conversationId : source.questionId;
  return `${source.kind}:${id.toLowerCase()}`;
}

export function rankingSourceKey(source: RankingSource): string {
  return source.kind === "mapping"
    ? rankingSourceIdentity(source)
    : `${rankingSourceIdentity(source)}:${source.version}`;
}

// Raw is implicit: it cannot be renamed, removed or assigned group sources.
export const rankingOptionNameLimit = 100;
export interface RankingConfig {
  enabled: boolean;
  defaultOptionId: string;
  options: { id: string; label: string; sources: RankingSource[] }[];
}
