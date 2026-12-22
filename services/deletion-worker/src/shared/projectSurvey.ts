/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { surveyQuestionEdit } from "./surveyChoice.js";
import { surveyGeography } from "./surveyGeography.js";

import {
    isPostgresText,
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
} from "./shared.js";

const surveyItemId = z.uuid().toLowerCase();
const invalidSurveyText = "Invalid survey text";
const surveyText = z
    .string()
    .trim()
    .min(1)
    .refine(isPostgresText, invalidSurveyText);

const option = z.strictObject({
    id: surveyItemId,
    label: surveyText.max(MAX_LENGTH_SURVEY_OPTION),
    allowsText: z.boolean().optional(),
    textChangeIsSemantic: z.boolean().optional(),
});

const choiceQuestion = z.strictObject({
    id: surveyItemId,
    geography: surveyGeography.optional(),
    prompt: surveyText.max(MAX_LENGTH_SURVEY_QUESTION),
    semanticVersion: z.int().positive().optional(),
    textChangeIsSemantic: z.boolean().optional(),
    required: z.boolean(),
    isPublicAggregateSuppressionEnabled: z.boolean().default(true),
    options: z
        .array(option)
        .refine(
            (options) =>
                new Set(options.map(({ id }) => id)).size === options.length,
        )
        .superRefine((options, context) => {
            const firstIndex = new Map<string, number>();
            const duplicates = new Set<number>();
            for (const [index, { label }] of options.entries()) {
                // Empty labels already have a required-text issue.
                if (!label) continue;
                const key = label.toLowerCase();
                const first = firstIndex.get(key);
                if (first === undefined) firstIndex.set(key, index);
                else {
                    duplicates.add(first);
                    duplicates.add(index);
                }
            }
            for (const index of duplicates)
                context.addIssue({
                    code: "custom",
                    path: [index, "label"],
                    message: "Option labels must be distinct",
                });
        }),
});

const singleChoice = choiceQuestion.extend({
    multiple: z.literal(false),
    minSelections: z.literal(1).default(1),
    maxSelections: z.literal(1).optional(),
});

const multipleChoice = choiceQuestion
    .extend({
        multiple: z.literal(true),
        minSelections: z.int().positive().default(1),
        maxSelections: z.int().positive().optional(),
    })
    .superRefine((question, context) => {
        const available = question.options.length;
        if (question.minSelections > available) {
            context.addIssue({
                code: "custom",
                path: ["minSelections"],
                message: "Minimum exceeds the available choices",
            });
        }
        if (
            question.maxSelections !== undefined &&
            (question.maxSelections < question.minSelections ||
                question.maxSelections > available)
        ) {
            context.addIssue({
                code: "custom",
                path: ["maxSelections"],
                message:
                    "Maximum must be between the minimum and the available choices",
            });
        }
    });

export const projectSurveySchema = z.strictObject({
    questions: z
        .array(
            z
                .discriminatedUnion("multiple", [singleChoice, multipleChoice])
                .superRefine((question, ctx) => {
                    if (question.geography?.resolved) {
                        if (question.multiple || question.options.length)
                            ctx.addIssue({
                                code: "custom",
                                path: ["geography"],
                                message: "Geographic answers use the directory",
                            });
                    } else if (question.options.length < 2)
                        ctx.addIssue({
                            code: "too_small",
                            origin: "array",
                            minimum: 2,
                            inclusive: true,
                            path: ["options"],
                        });
                }),
        )
        .min(1)
        .refine(
            (questions) =>
                new Set(questions.map(({ id }) => id)).size ===
                questions.length,
        ),
});
export type ProjectSurvey = z.infer<typeof projectSurveySchema>;
export type ProjectSurveyQuestion = ProjectSurvey["questions"][number];

// Both inputs are normalized by projectSurveySchema. Array order is part of the survey.
export function sameSurvey({
    previous,
    survey,
}: {
    previous: ProjectSurvey | undefined;
    survey: ProjectSurvey | undefined;
}): boolean {
    return (
        previous === survey ||
        JSON.stringify(previous) === JSON.stringify(survey)
    );
}

export class SurveyPrivacyProtectionError extends Error {
    constructor() {
        super("Cannot disable saved small-count protection");
    }
}

export function projectSurveyQuestionErrors(error: z.ZodError<ProjectSurvey>) {
    return z.treeifyError(error, (issue) =>
        issue.code === "custom" && issue.message === invalidSurveyText
            ? "invalid_text"
            : issue.code,
    ).properties?.questions?.items;
}

export function surveyChoiceConfig(q: ProjectSurveyQuestion) {
    return {
        questionText: q.prompt,
        isRequired: q.required,
        textChangeIsSemantic: q.textChangeIsSemantic,
        constraints: {
            geography: q.geography,
            minSelections: q.minSelections,
            maxSelections: q.multiple ? q.maxSelections : 1,
            multiple:
                q.multiple && q.maxSelections === 1
                    ? (true as const)
                    : undefined,
        },
        options: q.options.map((option) => ({
            optionSlugId: option.id,
            optionText: option.label,
            textChangeIsSemantic: option.textChangeIsSemantic,
            allowsText: option.allowsText ?? false,
        })),
    };
}

export function finalizeSurveyEdit({
    survey,
    confirmedSurvey,
    saved = false,
}: {
    survey: ProjectSurvey;
    confirmedSurvey: ProjectSurvey | undefined;
    saved?: boolean;
}): ProjectSurvey {
    const originals = new Map(confirmedSurvey?.questions.map((q) => [q.id, q]));
    return {
        questions: survey.questions.map((question) => {
            const original = originals.get(question.id);
            if (
                original?.isPublicAggregateSuppressionEnabled &&
                !question.isPublicAggregateSuppressionEnabled
            )
                throw new SurveyPrivacyProtectionError();
            const { meaningChanged } = surveyQuestionEdit({
                previous: original && surveyChoiceConfig(original),
                next: surveyChoiceConfig(question),
            });
            const originalOptions = new Map(
                original?.options.map((option) => [option.id, option]),
            );
            const options = question.options.map((option) => {
                const previous = originalOptions.get(option.id);
                return {
                    ...option,
                    allowsText: option.allowsText ? true : undefined,
                    textChangeIsSemantic:
                        !saved && previous && option.label !== previous.label
                            ? option.textChangeIsSemantic
                            : undefined,
                };
            });
            return {
                ...question,
                ...(question.multiple ? {} : { maxSelections: undefined }),
                options,
                textChangeIsSemantic:
                    !saved && original && question.prompt !== original.prompt
                        ? question.textChangeIsSemantic
                        : undefined,
                semanticVersion:
                    original && meaningChanged
                        ? (original.semanticVersion ?? 1) + 1
                        : original?.semanticVersion,
            };
        }),
    };
}
