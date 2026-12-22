import type { PostApiV1ConversationParticipantOnboardingSurveyReadResponse } from "#lib/api/generated/types.gen.js";

type Question = Extract<
  PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
  { success: true }
>["questions"][number];

export function needsSurveyAnswerConfirmation(question: Question) {
  return (
    question.isStale &&
    question.answeredQuestionSemanticVersion === question.currentSemanticVersion
  );
}
