import * as m from "#lib/paraglide/messages.js";

import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";

type ExampleKind = "age" | "location" | "gender";

export function projectSurveyExampleContent(kind: ExampleKind) {
  const examples = {
    age: {
      prompt: m.project_survey_age_prompt(),
      labels: [
        m.project_survey_under_18(),
        "18–24",
        "25–34",
        "35–44",
        "45–54",
        "55–64",
        m.project_survey_65_over(),
      ],
    },
    location: {
      prompt: m.project_survey_location_prompt(),
      labels: [
        m.project_survey_project_area(),
        m.project_survey_nearby(),
        m.project_survey_elsewhere(),
      ],
    },
    gender: {
      prompt: m.project_survey_gender_prompt(),
      labels: [
        m.project_survey_woman(),
        m.project_survey_man(),
        m.project_survey_nonbinary(),
        m.project_survey_another_identity(),
      ],
    },
  };
  const { prompt, labels } = examples[kind];
  return {
    prompt,
    options: [...labels, m.project_survey_prefer_not()].map((label) => ({
      label,
    })),
  };
}

export function createProjectSurveyExample(
  kind: ExampleKind,
): ProjectSurveyQuestion {
  const { prompt, options } = projectSurveyExampleContent(kind);
  return {
    id: crypto.randomUUID(),
    prompt,
    multiple: false,
    minSelections: 1,
    required: kind === "location",
    isPublicAggregateSuppressionEnabled: true,
    options: options.map(({ label }) => ({
      id: crypto.randomUUID(),
      label,
    })),
  };
}
