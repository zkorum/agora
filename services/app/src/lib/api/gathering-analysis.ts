import type { PostApiV1GatheringResponsesListResponse } from "./generated/types.gen.js";

type ResponseRow = PostApiV1GatheringResponsesListResponse["responses"][number];

type ResponseContent = Readonly<
  Pick<ResponseRow, "responseSlugId" | "authorUsername" | "moderation"> &
    Partial<Pick<ResponseRow, "sourceVersion" | "displayContent">> & {
      answers: readonly Readonly<ResponseRow["answers"][number]>[];
    }
>;

export type GatheringParticipantResponse = ResponseContent &
  Readonly<{ isSeed: false; savedAt: ResponseRow["savedAt"] }>;

// Locally authored seeds do not have a submission timestamp.
export type GatheringAnalysisResponse =
  | GatheringParticipantResponse
  | (ResponseContent &
      Readonly<{ isSeed: true; savedAt?: ResponseRow["savedAt"] }>);
