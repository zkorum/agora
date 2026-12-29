import type { PostApiV1ConversationManagementActivitySaveData } from "#lib/api/generated/types.gen.js";
import { surveyKey } from "$logic/agora/draft-settings-review.js";
import type { DraftSettingsEdit } from "$state/agora/draft-settings.js";

import type {
  ProjectSurvey,
  ProjectSurveyQuestion,
} from "../../../../../shared/src/projectSurvey.js";
import { isSingleChoice } from "../../../../../shared/src/surveyChoice.js";

type ActivitySurveyConfig = NonNullable<
  PostApiV1ConversationManagementActivitySaveData["body"]["survey"]
>["surveyConfig"];

type StagedSurvey = NonNullable<DraftSettingsEdit["survey"]>;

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
  editorIds,
}: {
  source: ActivitySurveyConfig;
  semanticVersions?: Readonly<Record<string, number>>;
  editorIds?: StagedSurvey["editorIds"];
}) {
  let optionIndex = 0;
  const entries = surveyDisplayOrder(source?.questions ?? []).map(
    (question, index) => {
      const keys = editorIds?.[index];
      const id = keys?.question ?? localSurveyId({ kind: "question", index });
      const options = surveyDisplayOrder(question.options).map(
        (option, oi) => ({
          id:
            keys?.options[oi] ??
            localSurveyId({ kind: "option", index: optionIndex++ }),
          option,
        }),
      );
      const base = {
        id,
        semanticVersion: question.questionSlugId
          ? semanticVersions?.[question.questionSlugId]
          : undefined,
        prompt: question.questionText,
        geography: question.constraints.geography,
        textChangeIsSemantic: keys && question.textChangeIsSemantic,
        required: question.isRequired,
        isPublicAggregateSuppressionEnabled:
          question.isPublicAggregateSuppressionEnabled ?? true,
        options: options.map(({ id, option }) => ({
          id,
          label: option.optionText,
          textChangeIsSemantic: keys && option.textChangeIsSemantic,
          allowsText: option.allowsText ? true : undefined,
        })),
      };
      const field: ProjectSurveyQuestion = isSingleChoice(question.constraints)
        ? { ...base, multiple: false, minSelections: 1 }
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

// A merged review has no local keys. Only persisted slugs can link its rows
// to a different snapshot; never inherit another question's protection by index.
function reviewedIds({
  submitted,
  originals,
}: {
  submitted: ActivitySurveyConfig;
  originals: ReturnType<typeof activitySurveyFromConfig>["originals"];
}) {
  let nextOption = 0;
  const bySlug = new Map(
    [...originals].map(([id, row]) => {
      nextOption += row.options.size;
      return [row.question.questionSlugId, { id, row }];
    }),
  );
  return surveyDisplayOrder(submitted?.questions ?? []).map(
    (question, index) => {
      const previous =
        question.questionSlugId !== undefined
          ? bySlug.get(question.questionSlugId)
          : undefined;
      const options = new Map(
        [...(previous?.row.options ?? [])].map(([id, option]) => [
          option.optionSlugId,
          id,
        ]),
      );
      return {
        question:
          previous?.id ??
          localSurveyId({ kind: "question", index: originals.size + index }),
        options: surveyDisplayOrder(question.options).map(
          ({ optionSlugId }) =>
            (optionSlugId !== undefined
              ? options.get(optionSlugId)
              : undefined) ??
            localSurveyId({ kind: "option", index: nextOption++ }),
        ),
      };
    },
  );
}

export function draftSurveyField({
  source,
  staged,
}: {
  source: StagedSurvey["submitted"];
  staged?: StagedSurvey;
}) {
  const confirmed = activitySurveyFromConfig({ source });
  const current = staged
    ? activitySurveyFromConfig({
        source: staged.submitted,
        editorIds:
          staged.editorIds ??
          reviewedIds({
            submitted: staged.submitted,
            originals: confirmed.originals,
          }),
      })
    : confirmed;
  return {
    survey: current.survey,
    displays: current.displays,
    confirmedSurvey: confirmed.survey,
    stage({
      survey,
      displays,
    }: {
      survey: ProjectSurvey | undefined;
      displays: ChoiceDisplays;
    }): StagedSurvey | undefined {
      const submitted = activitySurveyToConfig({
        survey,
        displays,
        originals: current.originals,
        confirmed: confirmed.originals,
      });
      if (surveyKey(submitted) === surveyKey(source)) return;
      return {
        submitted,
        editorIds: survey?.questions.map((question) => ({
          question: question.id,
          options: question.options.map(({ id }) => id),
        })),
      };
    },
  };
}

export function activitySurveyToConfig({
  survey,
  originals,
  confirmed = originals,
  displays,
}: {
  survey: ProjectSurvey | undefined;
  originals: ReturnType<typeof activitySurveyFromConfig>["originals"];
  confirmed?: ReturnType<typeof activitySurveyFromConfig>["originals"];
  displays?: ChoiceDisplays;
}) {
  if (!survey) return null;
  return {
    questions: survey.questions.map((question, displayOrder) => {
      const previous = originals.get(question.id);
      const original = previous?.question;
      const saved = confirmed.get(question.id);
      return {
        questionSlugId: original?.questionSlugId,
        questionText: question.prompt,
        questionType: "choice",
        isRequired: question.required,
        displayOrder,
        constraints: {
          type: "choice",
          geography: question.geography,
          minSelections: question.minSelections,
          maxSelections: question.multiple ? question.maxSelections : 1,
          multiple:
            question.multiple && question.maxSelections === 1
              ? true
              : undefined,
        },
        choiceDisplay: question.geography
          ? "dropdown"
          : (displays?.[question.id] ?? original?.choiceDisplay ?? "auto"),
        isPublicAggregateSuppressionEnabled:
          question.isPublicAggregateSuppressionEnabled,
        textChangeIsSemantic: question.textChangeIsSemantic
          ? true
          : saved?.question.questionText === question.prompt
            ? saved.question.textChangeIsSemantic
            : undefined,
        options: question.options.map((option, displayOrder) => {
          const originalOption = previous?.options.get(option.id);
          const savedOption = saved?.options.get(option.id);
          return {
            optionSlugId: originalOption?.optionSlugId,
            optionText: option.label,
            allowsText:
              option.allowsText ?? (savedOption?.allowsText ? false : undefined),
            displayOrder,
            textChangeIsSemantic: option.textChangeIsSemantic
              ? true
              : savedOption?.optionText === option.label
                ? savedOption.textChangeIsSemantic
                : undefined,
          };
        }),
      };
    }),
  } satisfies ActivitySurveyConfig;
}
