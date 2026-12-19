/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

import {
    isPostgresText,
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
} from "./shared.js";

// The first version is implicit in existing session-storage surveys.
const semanticVersion = z.int().positive().optional();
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
    semanticVersion,
});

const choiceQuestion = z.strictObject({
    id: surveyItemId,
    prompt: surveyText.max(MAX_LENGTH_SURVEY_QUESTION),
    semanticVersion,
    promptSemanticVersion: semanticVersion,
    required: z.boolean(),
    isPublicAggregateSuppressionEnabled: z.boolean().default(true),
    options: z
        .array(option)
        .min(2)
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
        .array(z.discriminatedUnion("multiple", [singleChoice, multipleChoice]))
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

export function nextSurveySemanticVersion(version: number | undefined): number {
    const next = (version ?? 1) + 1;
    if (!Number.isSafeInteger(next))
        throw new RangeError("Survey version exceeds the safe integer range");
    return next;
}

function savedWordingVersion({
    wordingChanged,
    proposed,
    previous,
}: {
    wordingChanged: boolean;
    proposed: number | undefined;
    previous: number | undefined;
}): number | undefined {
    return wordingChanged && (proposed ?? 1) > (previous ?? 1)
        ? nextSurveySemanticVersion(previous)
        : previous;
}

/** Only a confirmed save assigns versions. Reopening staged activity edits
 * must not advance a question twice or assign history to a new option. */
export function finalizeSurveyEdit({
    survey,
    confirmedSurvey,
}: {
    survey: ProjectSurvey;
    confirmedSurvey: ProjectSurvey | undefined;
}): ProjectSurvey {
    const originals = new Map(confirmedSurvey?.questions.map((q) => [q.id, q]));
    return {
        questions: survey.questions.map((question) => {
            const original = originals.get(question.id);
            if (!original)
                return {
                    ...question,
                    semanticVersion: undefined,
                    promptSemanticVersion: undefined,
                    options: question.options.map((option) => ({
                        ...option,
                        semanticVersion: undefined,
                    })),
                };
            if (
                original.isPublicAggregateSuppressionEnabled &&
                !question.isPublicAggregateSuppressionEnabled
            )
                throw new SurveyPrivacyProtectionError();
            const promptSemanticVersion = savedWordingVersion({
                wordingChanged: question.prompt !== original.prompt,
                proposed: question.promptSemanticVersion,
                previous: original.promptSemanticVersion,
            });
            const originalOptions = new Map(
                original.options.map((option) => [option.id, option]),
            );
            let answersChanged =
                promptSemanticVersion !== original.promptSemanticVersion ||
                question.multiple !== original.multiple ||
                question.minSelections !== original.minSelections ||
                (question.multiple &&
                    question.maxSelections !== original.maxSelections) ||
                question.options.length !== original.options.length;
            const options = question.options.map((option) => {
                const previous = originalOptions.get(option.id);
                if (!previous) {
                    answersChanged = true;
                    return { ...option, semanticVersion: undefined };
                }
                const semanticVersion = savedWordingVersion({
                    wordingChanged: option.label !== previous.label,
                    proposed: option.semanticVersion,
                    previous: previous.semanticVersion,
                });
                if (semanticVersion !== previous.semanticVersion)
                    answersChanged = true;
                return { ...option, semanticVersion };
            });
            return {
                ...question,
                options,
                promptSemanticVersion,
                semanticVersion: answersChanged
                    ? nextSurveySemanticVersion(original.semanticVersion)
                    : original.semanticVersion,
            };
        }),
    };
}
