import type { PostApiV1ConversationManagementActivitySaveData } from "#lib/api/generated/types.gen.js";

import type {
  ProjectSurvey,
  ProjectSurveyQuestion,
} from "../../../../../shared/src/projectSurvey.js";

type ActivitySurveyConfig = NonNullable<
  PostApiV1ConversationManagementActivitySaveData["body"]["survey"]
>["surveyConfig"];

/** Match participant-facing settings and any existing row IDs, but not IDs
 * assigned by the server to newly submitted rows. */
export function matchesSurveyConfig({
  submitted,
  read,
}: {
  submitted: ActivitySurveyConfig;
  read: ActivitySurveyConfig;
}) {
  if (!submitted || !read) return submitted === read;
  const actual = surveyDisplayOrder(read.questions);
  return (
    submitted.questions.length === actual.length &&
    surveyDisplayOrder(submitted.questions).every((question, index) => {
      const saved = actual.at(index);
      if (
        !saved ||
        (question.questionSlugId !== undefined &&
          question.questionSlugId !== saved.questionSlugId) ||
        question.questionText !== saved.questionText ||
        question.isRequired !== saved.isRequired ||
        question.choiceDisplay !== saved.choiceDisplay ||
        (question.isPublicAggregateSuppressionEnabled ?? true) !==
          (saved.isPublicAggregateSuppressionEnabled ?? true) ||
        question.constraints.minSelections !==
          saved.constraints.minSelections ||
        question.constraints.maxSelections !==
          saved.constraints.maxSelections ||
        question.options.length !== saved.options.length
      )
        return false;
      const actualOptions = surveyDisplayOrder(saved.options);
      return surveyDisplayOrder(question.options).every(
        (option, optionIndex) => {
          const current = actualOptions.at(optionIndex);
          return (
            !!current &&
            (option.optionSlugId === undefined ||
              option.optionSlugId === current.optionSlugId) &&
            option.optionText === current.optionText &&
            (option.allowsText ?? false) === (current.allowsText ?? false)
          );
        },
      );
    })
  );
}

export function surveyDisplayOrder<T extends { displayOrder: number }>(
  rows: readonly T[],
) {
  return [...rows].sort(
    (left, right) => left.displayOrder - right.displayOrder,
  );
}

export function localSurveyId({
  kind,
  index,
}: {
  kind: "question" | "option";
  index: number;
}) {
  // The shared editor uses UUIDs. Keep identical projections stable and never
  // send these local keys to the API. Survey scopes have separate answer sets.
  const group = kind === "question" ? "0000" : "0001";
  return `00000000-${group}-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

export function activitySurveyFromConfig({
  source,
  semanticVersions,
}: {
  source: ActivitySurveyConfig;
  semanticVersions?: Readonly<Record<string, number>>;
}) {
  let optionIndex = 0;
  const entries = surveyDisplayOrder(source?.questions ?? []).map(
    (question, index) => {
      const id = localSurveyId({ kind: "question", index });
      const options = surveyDisplayOrder(question.options).map((option) => ({
        id: localSurveyId({ kind: "option", index: optionIndex++ }),
        option,
      }));
      const base = {
        id,
        semanticVersion: question.questionSlugId
          ? semanticVersions?.[question.questionSlugId]
          : undefined,
        prompt: question.questionText,
        required: question.isRequired,
        isPublicAggregateSuppressionEnabled:
          question.isPublicAggregateSuppressionEnabled ?? true,
        options: options.map(({ id, option }) => ({
          id,
          label: option.optionText,
          allowsText: option.allowsText,
        })),
      };
      const field: ProjectSurveyQuestion =
        question.constraints.maxSelections === 1
          ? { ...base, multiple: false, minSelections: 1, maxSelections: 1 }
          : {
              ...base,
              multiple: true,
              minSelections: question.constraints.minSelections,
              maxSelections: question.constraints.maxSelections,
            };
      return { id, question, options, field };
    },
  );
  const originals = new Map(
    entries.map(({ id, question, options }) => [
      id,
      {
        question,
        options: new Map(options.map(({ id, option }) => [id, option])),
      },
    ]),
  );
  const survey = entries.length
    ? { questions: entries.map(({ field }) => field) }
    : undefined;
  const questionSlugIds = Object.fromEntries(
    entries.flatMap(({ id, question }) =>
      question.questionSlugId ? [[id, question.questionSlugId]] : [],
    ),
  );
  const displays = Object.fromEntries(
    entries.map(({ id, question }) => [id, question.choiceDisplay]),
  );
  return { survey, originals, questionSlugIds, displays };
}

export type ChoiceDisplays = ReturnType<
  typeof activitySurveyFromConfig
>["displays"];

export function activitySurveyToConfig({
  survey,
  originals,
  displays,
}: {
  survey: ProjectSurvey | undefined;
  originals: ReturnType<typeof activitySurveyFromConfig>["originals"];
  displays?: ChoiceDisplays;
}) {
  if (!survey) return null;
  return {
    questions: survey.questions.map((question, displayOrder) => {
      const previous = originals.get(question.id);
      const original = previous?.question;
      return {
        questionSlugId: original?.questionSlugId,
        questionText: question.prompt,
        questionType: "choice",
        isRequired: question.required,
        displayOrder,
        constraints: {
          type: "choice",
          minSelections: question.minSelections,
          maxSelections: question.multiple ? question.maxSelections : 1,
        },
        choiceDisplay:
          displays?.[question.id] ?? original?.choiceDisplay ?? "auto",
        isPublicAggregateSuppressionEnabled:
          question.isPublicAggregateSuppressionEnabled,
        textChangeIsSemantic:
          (question.promptSemanticVersion ?? 1) > 1
            ? true
            : original?.textChangeIsSemantic,
        options: question.options.map((option, displayOrder) => {
          const originalOption = previous?.options.get(option.id);
          return {
            optionSlugId: originalOption?.optionSlugId,
            optionText: option.label,
            allowsText: option.allowsText,
            displayOrder,
            textChangeIsSemantic:
              (option.semanticVersion ?? 1) > 1
                ? true
                : originalOption?.textChangeIsSemantic,
          };
        }),
      };
    }),
  } satisfies ActivitySurveyConfig;
}
