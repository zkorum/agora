import * as m from "#lib/paraglide/messages.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import type { DialogProps } from "$ui/shared/view-types.js";

export function participantSurveyHeading({
  number,
  isFirstQuestion,
}: {
  number: number;
  isFirstQuestion: boolean;
}): Pick<DialogProps, "title" | "description" | "headingRole"> {
  if (isFirstQuestion)
    return {
      title: m.participant_survey_welcome_title(),
      description: m.participant_survey_welcome_intro(),
      headingRole: "compact",
    };
  return {
    title: m.project_survey_question({ number: formatExactAmount(number) }),
    headingRole: "hidden",
  };
}
