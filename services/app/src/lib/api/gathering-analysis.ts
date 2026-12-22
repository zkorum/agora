import type { PostApiV1GatheringResponsesListResponse } from "./generated/types.gen.js";

type ResponseRow = PostApiV1GatheringResponsesListResponse["responses"][number];

export type GatheringAnalysisResponse = Readonly<
  Pick<
    ResponseRow,
    "responseSlugId" | "authorUsername" | "moderation" | "savedAt"
  > &
    Partial<Pick<ResponseRow, "sourceVersion" | "displayContent">> & {
      answers: readonly Readonly<ResponseRow["answers"][number]>[];
    }
>;

export type GatheringParticipantResponse = GatheringAnalysisResponse;
