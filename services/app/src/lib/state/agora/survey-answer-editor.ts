import {
  type ParticipantSurveyAnswer,
  surveyAnswerDraft,
} from "$logic/agora/participant-survey-answer.js";

import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";

export function surveyAnswerEditor({
  question,
  read,
  write,
}: {
  question: ProjectSurveyQuestion;
  read: () => ParticipantSurveyAnswer;
  write: (answer: ParticipantSurveyAnswer) => void;
}) {
  return {
    get selected() {
      return read().selected;
    },
    get geographicLabel() {
      return read().geographicLabel;
    },
    selectGeography: (option: { value: string; label: string } | undefined) => {
      write({
        selected: option ? [option.value] : [],
        geographicLabel: option?.label,
        optionTextValues: {},
      });
    },
    get optionTextValues() {
      return read().optionTextValues;
    },
    select: (selected: string[]) => {
      write(
        surveyAnswerDraft({
          question,
          selected,
          optionTextValues: read().optionTextValues,
        }),
      );
    },
    setOptionText: ({ id, value }: { id: string; value: string }) => {
      const { selected, optionTextValues } = read();
      write(
        surveyAnswerDraft({
          question,
          selected,
          optionTextValues: { ...optionTextValues, [id]: value },
        }),
      );
    },
  };
}
