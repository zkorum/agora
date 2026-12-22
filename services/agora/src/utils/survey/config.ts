import {
  MAX_LENGTH_SURVEY_OPTION,
  MAX_LENGTH_SURVEY_QUESTION,
  PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
} from "src/shared/shared";
import type {
  SurveyChoiceDisplay,
  SurveyConfig,
  SurveyQuestionConfig,
  SurveyQuestionConstraints,
  SurveyQuestionOption,
} from "src/shared/types/zod";
import { zodSurveyConfigInput } from "src/shared/types/zod";

export const SURVEY_CHOICE_DROPDOWN_OPTION_THRESHOLD = 8;
export const SURVEY_LARGE_OPTION_WARNING_THRESHOLD = 7;
export { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD };

export function shouldUseSurveyChoiceDropdown({
  choiceDisplay,
  optionCount,
  dropdownThreshold = SURVEY_CHOICE_DROPDOWN_OPTION_THRESHOLD,
}: {
  choiceDisplay: SurveyChoiceDisplay;
  optionCount: number;
  dropdownThreshold?: number;
}): boolean {
  if (choiceDisplay === "dropdown") {
    return true;
  }

  if (choiceDisplay === "list") {
    return false;
  }

  return optionCount > dropdownThreshold;
}

export function shouldWarnAboutLargeSurveyOptionSet({
  choiceDisplay,
  optionCount,
  warningThreshold = SURVEY_LARGE_OPTION_WARNING_THRESHOLD,
}: {
  choiceDisplay: SurveyChoiceDisplay;
  optionCount: number;
  warningThreshold?: number;
}): boolean {
  return choiceDisplay === "list" && optionCount > warningThreshold;
}

export function createChoiceSurveyQuestionConstraints(): SurveyQuestionConstraints {
  return {
    type: "choice",
    minSelections: 1,
    maxSelections: 1,
  };
}

export function normalizeChoiceSurveyQuestionConstraints({
  constraints,
  optionCount,
}: {
  constraints: SurveyQuestionConstraints;
  optionCount: number;
}): SurveyQuestionConstraints {
  const { minSelections, maxSelections } = constraints;
  const maxSelectableOptions = Math.max(optionCount, 1);
  const normalizedMinSelections = Math.min(
    Math.max(minSelections, 1),
    maxSelectableOptions
  );

  return {
    ...constraints,
    minSelections: normalizedMinSelections,
    maxSelections:
      maxSelections === undefined
        ? undefined
        : Math.min(
            Math.max(maxSelections, normalizedMinSelections),
            maxSelectableOptions
          ),
  };
}

export function createEmptySurveyOption({
  displayOrder,
}: {
  displayOrder: number;
}): SurveyQuestionOption {
  return {
    optionText: "",
    displayOrder,
  };
}

export function createEmptySurveyQuestion({
  displayOrder,
}: {
  displayOrder: number;
}): SurveyQuestionConfig {
  return {
    questionType: "choice",
    choiceDisplay: "auto",
    isPublicAggregateSuppressionEnabled: false,
    questionText: "",
    isRequired: true,
    displayOrder,
    constraints: createChoiceSurveyQuestionConstraints(),
    options: [
      createEmptySurveyOption({ displayOrder: 0 }),
      createEmptySurveyOption({ displayOrder: 1 }),
    ],
  };
}

export function normalizeSurveyConfig({
  surveyConfig,
}: {
  surveyConfig: SurveyConfig | null;
}): SurveyConfig | null {
  if (surveyConfig === null) {
    return null;
  }

  const normalizedQuestions = surveyConfig.questions.map(
    (question, questionIndex) => {
      if (question.constraints.geography?.resolved)
        return { ...question, displayOrder: questionIndex };
      const questionBase = {
        questionSlugId: question.questionSlugId,
        questionText: question.questionText.slice(
          0,
          MAX_LENGTH_SURVEY_QUESTION
        ),
        isRequired: question.isRequired,
        displayOrder: questionIndex,
        textChangeIsSemantic: question.textChangeIsSemantic,
      };

      const baseOptions = question.options.map((option, optionIndex) => ({
        ...option,
        optionText: option.optionText.slice(0, MAX_LENGTH_SURVEY_OPTION),
        displayOrder: optionIndex,
      }));
      const options =
        baseOptions.length >= 2
          ? baseOptions
          : [
              ...baseOptions,
              ...Array.from({ length: 2 - baseOptions.length }, (_, index) => {
                return createEmptySurveyOption({
                  displayOrder: baseOptions.length + index,
                });
              }),
            ];

      const choiceQuestion = {
        ...questionBase,
        questionType: "choice",
        choiceDisplay: question.choiceDisplay,
        isPublicAggregateSuppressionEnabled:
          question.isPublicAggregateSuppressionEnabled,
        constraints: normalizeChoiceSurveyQuestionConstraints({
          constraints: question.constraints,
          optionCount: options.length,
        }),
        options,
      } satisfies SurveyQuestionConfig;

      return choiceQuestion;
    }
  );

  if (normalizedQuestions.length === 0) {
    return null;
  }

  const candidateConfig = {
    questions: normalizedQuestions,
  } satisfies SurveyConfig;

  return candidateConfig;
}

export function cloneSurveyConfig({
  surveyConfig,
}: {
  surveyConfig: SurveyConfig | null;
}): SurveyConfig | null {
  if (surveyConfig === null) {
    return null;
  }

  return structuredClone(surveyConfig);
}

export function buildSurveyConfigForSave({
  surveyConfig,
}: {
  surveyConfig: SurveyConfig | null;
}):
  | {
      success: true;
      surveyConfig: SurveyConfig | null;
    }
  | {
      success: false;
      error: string;
    } {
  if (surveyConfig === null) {
    return {
      success: true,
      surveyConfig: null,
    };
  }

  if (surveyConfig.questions.length === 0) {
    return {
      success: true,
      surveyConfig: null,
    };
  }

  const hasEmptyQuestionText = surveyConfig.questions.some((question) => {
    return question.questionText.trim() === "";
  });

  if (hasEmptyQuestionText) {
    return {
      success: false,
      error: "Every survey question needs a prompt.",
    };
  }

  const hasInvalidChoiceOptions = surveyConfig.questions.some((question) => {
    if (question.constraints.geography?.resolved) return false;
    return (
      question.options.length < 2 ||
      question.options.some((option) => option.optionText.trim() === "")
    );
  });

  if (hasInvalidChoiceOptions) {
    return {
      success: false,
      error: "Every choice option needs text.",
    };
  }

  const parsedConfig = zodSurveyConfigInput.safeParse(
    normalizeSurveyConfig({ surveyConfig })
  );

  if (!parsedConfig.success) {
    return {
      success: false,
      error: "Please complete all survey questions before publishing.",
    };
  }

  return {
    success: true,
    surveyConfig: parsedConfig.data,
  };
}

// An unrelated edit from a stale Vue tab must not switch off a write-in
// another facilitator just enabled. Omitted flags preserve the stored value.
export function surveyConfigForUpdate({
  original,
  edited,
}: {
  original: SurveyConfig | null;
  edited: SurveyConfig;
}): SurveyConfig {
  const previous = new Map(
    original?.questions.flatMap((question) =>
      question.options.map(
        (option) => [option.optionSlugId, option.allowsText === true] as const
      )
    )
  );
  return {
    questions: edited.questions.map((question) => ({
      ...question,
      options: question.options.map(({ allowsText, ...option }) =>
        option.optionSlugId !== undefined &&
        previous.get(option.optionSlugId) === (allowsText === true)
          ? option
          : { ...option, allowsText }
      ),
    })),
  };
}

function areSurveyQuestionOptionsEqual({
  left,
  right,
}: {
  left: readonly SurveyQuestionOption[] | undefined;
  right: readonly SurveyQuestionOption[] | undefined;
}): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((option, index) => {
    const otherOption = right[index];

    return (
      option.optionSlugId === otherOption.optionSlugId &&
      option.optionText === otherOption.optionText &&
      (option.allowsText ?? false) === (otherOption.allowsText ?? false) &&
      option.displayOrder === otherOption.displayOrder &&
      option.textChangeIsSemantic === otherOption.textChangeIsSemantic
    );
  });
}

function areSurveyQuestionsEqual({
  left,
  right,
}: {
  left: readonly SurveyQuestionConfig[];
  right: readonly SurveyQuestionConfig[];
}): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((question, index) => {
    const otherQuestion = right[index];

    return (
      question.questionSlugId === otherQuestion.questionSlugId &&
      question.questionText === otherQuestion.questionText &&
      question.isRequired === otherQuestion.isRequired &&
      question.displayOrder === otherQuestion.displayOrder &&
      question.textChangeIsSemantic === otherQuestion.textChangeIsSemantic &&
      question.choiceDisplay === otherQuestion.choiceDisplay &&
      question.isPublicAggregateSuppressionEnabled ===
        otherQuestion.isPublicAggregateSuppressionEnabled &&
      question.constraints.multiple === otherQuestion.constraints.multiple &&
      JSON.stringify(question.constraints.geography) ===
        JSON.stringify(otherQuestion.constraints.geography) &&
      question.constraints.minSelections ===
        otherQuestion.constraints.minSelections &&
      question.constraints.maxSelections ===
        otherQuestion.constraints.maxSelections &&
      areSurveyQuestionOptionsEqual({
        left: question.options,
        right: otherQuestion.options,
      })
    );
  });
}

export function areSurveyConfigsEqual({
  left,
  right,
}: {
  left: SurveyConfig | null;
  right: SurveyConfig | null;
}): boolean {
  if (left === null || right === null) {
    return left === right;
  }

  return areSurveyQuestionsEqual({
    left: left.questions,
    right: right.questions,
  });
}

export interface SurveyConfigChangeSummary {
  addedQuestionCount: number;
  removedQuestionCount: number;
  updatedQuestionCount: number;
  addedOptionCount: number;
  removedOptionCount: number;
  updatedOptionCount: number;
}

function getQuestionKey({
  question,
  fallbackIndex,
}: {
  question: SurveyQuestionConfig;
  fallbackIndex: number;
}): string {
  return question.questionSlugId ?? `new-${String(fallbackIndex)}`;
}

function getOptionKey({
  option,
  questionKey,
  fallbackIndex,
}: {
  option: SurveyQuestionOption;
  questionKey: string;
  fallbackIndex: number;
}): string {
  return (
    option.optionSlugId ?? `${questionKey}-new-option-${String(fallbackIndex)}`
  );
}

export function summarizeSurveyConfigChanges({
  previousSurveyConfig,
  nextSurveyConfig,
}: {
  previousSurveyConfig: SurveyConfig | null;
  nextSurveyConfig: SurveyConfig | null;
}): SurveyConfigChangeSummary {
  const previousQuestions = previousSurveyConfig?.questions ?? [];
  const nextQuestions = nextSurveyConfig?.questions ?? [];

  const previousByKey = new Map(
    previousQuestions.map((question, index) => {
      return [
        getQuestionKey({ question, fallbackIndex: index }),
        question,
      ] as const;
    })
  );
  const nextByKey = new Map(
    nextQuestions.map((question, index) => {
      return [
        getQuestionKey({ question, fallbackIndex: index }),
        question,
      ] as const;
    })
  );

  let addedQuestionCount = 0;
  let removedQuestionCount = 0;
  let updatedQuestionCount = 0;
  let addedOptionCount = 0;
  let removedOptionCount = 0;
  let updatedOptionCount = 0;

  for (const [key, nextQuestion] of nextByKey) {
    const previousQuestion = previousByKey.get(key);

    if (previousQuestion === undefined) {
      addedQuestionCount += 1;
      continue;
    }

    const didQuestionChange =
      previousQuestion.choiceDisplay !== nextQuestion.choiceDisplay ||
      previousQuestion.questionText !== nextQuestion.questionText ||
      previousQuestion.isRequired !== nextQuestion.isRequired ||
      previousQuestion.isPublicAggregateSuppressionEnabled !==
        nextQuestion.isPublicAggregateSuppressionEnabled ||
      previousQuestion.constraints.multiple !==
        nextQuestion.constraints.multiple ||
      JSON.stringify(previousQuestion.constraints.geography) !==
        JSON.stringify(nextQuestion.constraints.geography) ||
      previousQuestion.constraints.minSelections !==
        nextQuestion.constraints.minSelections ||
      previousQuestion.constraints.maxSelections !==
        nextQuestion.constraints.maxSelections;

    if (didQuestionChange) {
      updatedQuestionCount += 1;
    }

    const previousOptions = previousQuestion.options;
    const nextOptions = nextQuestion.options;

    const previousOptionsByKey = new Map(
      previousOptions.map((option, index) => {
        return [
          getOptionKey({ option, questionKey: key, fallbackIndex: index }),
          option,
        ] as const;
      })
    );
    const nextOptionsByKey = new Map(
      nextOptions.map((option, index) => {
        return [
          getOptionKey({ option, questionKey: key, fallbackIndex: index }),
          option,
        ] as const;
      })
    );

    for (const [optionKey, nextOption] of nextOptionsByKey) {
      const previousOption = previousOptionsByKey.get(optionKey);

      if (previousOption === undefined) {
        addedOptionCount += 1;
        continue;
      }

      if (
        previousOption.optionText !== nextOption.optionText ||
        (previousOption.allowsText ?? false) !==
          (nextOption.allowsText ?? false) ||
        previousOption.textChangeIsSemantic !== nextOption.textChangeIsSemantic
      ) {
        updatedOptionCount += 1;
      }
    }

    for (const optionKey of previousOptionsByKey.keys()) {
      if (!nextOptionsByKey.has(optionKey)) {
        removedOptionCount += 1;
      }
    }
  }

  for (const key of previousByKey.keys()) {
    if (!nextByKey.has(key)) {
      removedQuestionCount += 1;
    }
  }

  return {
    addedQuestionCount,
    removedQuestionCount,
    updatedQuestionCount,
    addedOptionCount,
    removedOptionCount,
    updatedOptionCount,
  };
}
