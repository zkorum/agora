import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { shouldRecomputeAnalysisForSurveyConfigChange } from "@/shared-backend/surveyAnalysis.js";
import {
    meetsSurveyRequirements,
    surveyAnswerState,
    type SurveyQuestionRules,
} from "@/shared-backend/surveyAnswer.js";
import { participantSurveyStatus } from "./participantProjectSurvey.js";
import { answerProgress } from "./survey/answerProgress.js";

const examples = new URL(
    "../../../shared/tests/survey-answers.json",
    import.meta.url,
);
const cases = z
    .array(
        z.strictObject({
            required: z.boolean(),
            min: z.int().default(1),
            max: z.int().default(1),
            answer: z
                .strictObject({
                    version: z.int(),
                    choices: z.array(z.string()),
                })
                .optional(),
            state: z.enum(["missing", "needs_update", "skipped", "answered"]),
            eligible: z.boolean(),
        }),
    )
    .parse(JSON.parse(readFileSync(examples, "utf8")));

describe("survey participation", () => {
    it.each(cases)(
        "$answer with required=$required and limits $min–$max is $state",
        ({ required, min, max, answer: saved, state, eligible }) => {
            const question = {
                id: 1,
                currentSemanticVersion: 2,
                isRequired: required,
                constraints: {
                    type: "choice",
                    minSelections: min,
                    maxSelections: max,
                },
                optionSlugIds: ["a", "b"],
            } satisfies SurveyQuestionRules & { id: number };
            const answer = saved && {
                answeredQuestionSemanticVersion: saved.version,
                optionSlugIds: saved.choices,
            };
            expect(surveyAnswerState({ question, answer })).toBe(state);
            const progress = answerProgress({
                questionSlugId: "travel",
                question,
                answer,
            });
            const { surveyGate, routeResolution } = participantSurveyStatus({
                project: undefined,
                activityQuestions: [progress],
            });
            const ready = state === "answered" || state === "skipped";
            expect(surveyGate.canParticipate).toBe(ready);
            expect(surveyGate.status).toBe(
                ready
                    ? "complete_valid"
                    : saved
                      ? "needs_update"
                      : "not_started",
            );
            expect(routeResolution.kind).toBe(ready ? "summary" : "question");
            expect(progress.isPassed).toBe(state === "skipped");
            expect(progress.isMissingRequired).toBe(
                required && state === "missing",
            );
            if (state === "needs_update")
                expect(
                    progress.answeredQuestionSemanticVersion,
                ).toBeUndefined();
            expect(progress.currentAnswer?.optionSlugIds).toEqual(
                state === "answered" ? saved?.choices : undefined,
            );
            const input = {
                questions: [question],
                answersByQuestionId: new Map(
                    answer ? [[question.id, answer]] : [],
                ),
            };
            expect(
                meetsSurveyRequirements({ ...input, withdrawn: false }),
            ).toBe(eligible);
            expect(meetsSurveyRequirements({ ...input, withdrawn: true })).toBe(
                false,
            );
        },
    );
});

it("routes to an optional question before a later required one until explicitly skipped", () => {
    const first = {
        questionSlugId: "optional",
        isCurrentAnswerValid: false,
        isPassed: false,
        isStale: false,
    };
    const second = { ...first, questionSlugId: "required" };
    const route = (isPassed: boolean) =>
        participantSurveyStatus({
            project: undefined,
            activityQuestions: [{ ...first, isPassed }, second],
        }).routeResolution;
    expect(route(false)).toEqual({
        kind: "question",
        questionSlugId: "optional",
    });
    expect(route(true)).toEqual({
        kind: "question",
        questionSlugId: "required",
    });
});

it.each([
    [false, true, true, true],
    [true, false, true, true],
    [false, false, true, false],
    [true, true, false, false],
    [true, true, true, true],
])(
    "refreshes analysis for survey changes %s → %s, eligibility changed %s",
    (
        previousRequiresSurvey,
        nextRequiresSurvey,
        didQuestionEligibilityChange,
        expected,
    ) => {
        expect(
            shouldRecomputeAnalysisForSurveyConfigChange({
                previousRequiresSurvey,
                nextRequiresSurvey,
                didQuestionEligibilityChange,
            }),
        ).toBe(expected);
    },
);
