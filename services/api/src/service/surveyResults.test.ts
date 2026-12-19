import { describe, expect, it } from "vitest";
import {
    buildSurveyAggregateResultRows,
    buildSurveyCompletionCounts,
    type SurveyResultsContext,
    type SurveyParticipantResultState,
} from "./surveyResults.js";
import {
    deriveSurveyGate,
    type ActiveSurveyConfigRecord,
    type StoredSurveyAnswer,
    type SurveyParticipantState,
} from "@/service/surveyParticipation.js";

function buildSurveyAggregateRows({
    context,
    includeSuppression,
}: {
    context: SurveyResultsContext;
    includeSuppression: boolean;
}) {
    const rows = buildSurveyAggregateResultRows({
        context,
        includeFullRows: !includeSuppression,
    });
    return includeSuppression ? rows.suppressedRows : rows.fullRows;
}

const surveyConfig: ActiveSurveyConfigRecord = {
    id: 1,
    currentRevision: 1,
    questions: [
        {
            id: 11,
            slugId: "qMono001",
            questionType: "choice",
            choiceDisplay: "auto",
            currentSemanticVersion: 1,
            displayOrder: 0,
            isRequired: true,
            isPublicAggregateSuppressionEnabled: true,
            questionText: "Where are you from?",
            constraints: {
                type: "choice",
                minSelections: 1,
                maxSelections: 1,
            },
            options: [
                {
                    id: 101,
                    slugId: "optYes01",
                    displayOrder: 0,
                    optionText: "Yes",
                },
                {
                    id: 102,
                    slugId: "optNo001",
                    displayOrder: 1,
                    optionText: "No",
                },
            ],
        },
    ],
};

function createSurveyParticipantResultState({
    participantId,
    responseId,
    answersByQuestionId,
    withdrawnAt = null,
}: {
    participantId: string;
    responseId: number;
    answersByQuestionId: SurveyParticipantState["answersByQuestionId"];
    withdrawnAt?: Date | null;
}): SurveyParticipantResultState {
    const surveyState: SurveyParticipantState = {
        activeSurveyConfig: surveyConfig,
        response: {
            id: responseId,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            completedAt:
                withdrawnAt === null
                    ? new Date("2026-01-01T00:00:10.000Z")
                    : null,
            withdrawnAt,
        },
        answersByQuestionId,
    };

    return {
        participantId,
        surveyState,
        surveyGate: deriveSurveyGate({ surveyState, participantId }),
    };
}

function createCompleteMonoChoiceState({
    participantId,
    responseId,
    optionSlugId,
}: {
    participantId: string;
    responseId: number;
    optionSlugId: string;
}): SurveyParticipantResultState {
    const answersByQuestionId = new Map<number, StoredSurveyAnswer>([
        [
            11,
            {
                answerId: responseId * 10 + 1,
                answeredQuestionSemanticVersion: 1,
                optionSlugIds: [optionSlugId],
            },
        ],
    ]);

    return createSurveyParticipantResultState({
        participantId,
        responseId,
        answersByQuestionId,
    });
}

describe("buildSurveyAggregateRows", () => {
    it("counts Other once per respondent without exposing their optional text", () => {
        const participantStates = ["Train", "Bus", undefined].map(
            (text, index) =>
                createSurveyParticipantResultState({
                    participantId: `participant-${String(index)}`,
                    responseId: index + 1,
                    answersByQuestionId: new Map([
                        [
                            11,
                            {
                                answerId: index + 1,
                                answeredQuestionSemanticVersion: 1,
                                optionSlugIds: ["optNo001"],
                                optionTextValues: text
                                    ? { optNo001: text }
                                    : undefined,
                            },
                        ],
                    ]),
                }),
        );
        const result = buildSurveyAggregateResultRows({
            context: {
                activeSurveyConfig: {
                    ...surveyConfig,
                    questions: surveyConfig.questions.map((q) => ({
                        ...q,
                        isPublicAggregateSuppressionEnabled: false,
                        options: q.options.map((o) =>
                            o.slugId === "optNo001"
                                ? {
                                      ...o,
                                      optionText: "Other",
                                      allowsText: true,
                                  }
                                : o,
                        ),
                    })),
                },
                participantIds: new Set(
                    participantStates.map((p) => p.participantId),
                ),
                participantStates,
            },
            includeFullRows: true,
        });
        for (const rows of [result.suppressedRows, result.fullRows]) {
            expect(rows.map(({ option, count }) => [option, count])).toEqual([
                ["Yes", 0],
                ["Other", 3],
            ]);
            expect(JSON.stringify(rows)).not.toMatch(/Train|Bus/);
        }
    });

    it("suppresses the whole overall question block when a small non-zero cell is present", () => {
        const context: SurveyResultsContext = {
            activeSurveyConfig: surveyConfig,
            participantIds: new Set([
                "user-1",
                "user-2",
                "user-3",
                "user-4",
                "user-5",
                "user-6",
                "user-7",
            ]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "user-1",
                    responseId: 1,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-2",
                    responseId: 2,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-3",
                    responseId: 3,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-4",
                    responseId: 4,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-5",
                    responseId: 5,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-6",
                    responseId: 6,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-7",
                    responseId: 7,
                    optionSlugId: "optNo001",
                }),
            ],
        };

        const rows = buildSurveyAggregateRows({
            context,
            includeSuppression: true,
        });

        expect(
            buildSurveyAggregateRows({
                context,
                includeSuppression: false,
            }).map((row) => row.count),
        ).toEqual([6, 1]);
        expect(rows).toHaveLength(2);
        expect(rows.every((row) => row.scope === "overall")).toBe(true);
        expect(rows.every((row) => row.isSuppressed)).toBe(true);
        expect(rows.every((row) => row.count === undefined)).toBe(true);
        expect(rows.every((row) => row.percentage === undefined)).toBe(true);
        expect(
            rows.every(
                (row) => row.suppressionReason === "count_below_threshold",
            ),
        ).toBe(true);
    });

    it("keeps public aggregate counts when question suppression is disabled", () => {
        const nonSuppressingSurveyConfig: ActiveSurveyConfigRecord = {
            ...surveyConfig,
            questions: surveyConfig.questions.map((question) => ({
                ...question,
                isPublicAggregateSuppressionEnabled: false,
            })),
        };
        const context: SurveyResultsContext = {
            activeSurveyConfig: nonSuppressingSurveyConfig,
            participantIds: new Set(["user-1", "user-2", "user-3"]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "user-1",
                    responseId: 1,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-2",
                    responseId: 2,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-3",
                    responseId: 3,
                    optionSlugId: "optNo001",
                }),
            ],
        };

        const rows = buildSurveyAggregateRows({
            context,
            includeSuppression: true,
        });

        expect(rows).toHaveLength(2);
        expect(rows.every((row) => !row.isSuppressed)).toBe(true);
        expect(rows.map((row) => row.count)).toEqual([2, 1]);
        expect(
            rows.every((row) => !row.isPublicAggregateSuppressionEnabled),
        ).toBe(true);
    });

    it("does not suppress zero-count options in public aggregates", () => {
        const zeroOverallContext: SurveyResultsContext = {
            activeSurveyConfig: surveyConfig,
            participantIds: new Set([
                "user-z1",
                "user-z2",
                "user-z3",
                "user-z4",
                "user-z5",
            ]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "user-z1",
                    responseId: 11,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-z2",
                    responseId: 12,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-z3",
                    responseId: 13,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-z4",
                    responseId: 14,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "user-z5",
                    responseId: 15,
                    optionSlugId: "optYes01",
                }),
            ],
        };

        const zeroOverallRows = buildSurveyAggregateRows({
            context: zeroOverallContext,
            includeSuppression: true,
        });

        expect(
            zeroOverallRows.some(
                (row) =>
                    row.scope === "overall" &&
                    row.optionId === "optNo001" &&
                    row.count === 0 &&
                    !row.isSuppressed,
            ),
        ).toBe(true);
    });

    it("excludes survey-only responders from aggregate rows", () => {
        const context: SurveyResultsContext = {
            activeSurveyConfig: surveyConfig,
            participantIds: new Set(["voter-1"]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "voter-1",
                    responseId: 1,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "survey-only-1",
                    responseId: 2,
                    optionSlugId: "optNo001",
                }),
            ],
        };

        const rows = buildSurveyAggregateRows({
            context,
            includeSuppression: false,
        });

        expect(
            rows.some(
                (row) =>
                    row.scope === "overall" &&
                    row.optionId === "optYes01" &&
                    row.count === 1,
            ),
        ).toBe(true);
        expect(
            rows.some(
                (row) =>
                    row.scope === "overall" &&
                    row.optionId === "optNo001" &&
                    row.count === 0,
            ),
        ).toBe(true);
    });
});

describe("buildSurveyCompletionCounts", () => {
    it("folds withdrawn responses into not started counts", () => {
        const context: SurveyResultsContext = {
            activeSurveyConfig: surveyConfig,
            participantIds: new Set([
                "user-1",
                "user-2",
                "user-3",
                "user-4",
                "user-5",
            ]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "user-1",
                    responseId: 1,
                    optionSlugId: "optYes01",
                }),
                createSurveyParticipantResultState({
                    participantId: "user-2",
                    responseId: 2,
                    answersByQuestionId: new Map([
                        [
                            11,
                            {
                                answerId: 21,
                                answeredQuestionSemanticVersion: 0,
                                optionSlugIds: ["optYes01"],
                            },
                        ],
                    ]),
                }),
                createSurveyParticipantResultState({
                    participantId: "user-3",
                    responseId: 3,
                    answersByQuestionId: new Map(),
                }),
                createSurveyParticipantResultState({
                    participantId: "user-4",
                    responseId: 4,
                    answersByQuestionId: new Map(),
                    withdrawnAt: new Date("2026-01-01T00:00:20.000Z"),
                }),
            ],
        };

        expect(buildSurveyCompletionCounts({ context })).toEqual({
            total: 5,
            completeValid: 1,
            needsUpdate: 1,
            notStarted: 3,
            inProgress: 0,
        });
    });

    it("ignores survey-only responders in completion counts", () => {
        const context: SurveyResultsContext = {
            activeSurveyConfig: surveyConfig,
            participantIds: new Set(["voter-1", "voter-2"]),
            participantStates: [
                createCompleteMonoChoiceState({
                    participantId: "voter-1",
                    responseId: 1,
                    optionSlugId: "optYes01",
                }),
                createCompleteMonoChoiceState({
                    participantId: "survey-only-1",
                    responseId: 2,
                    optionSlugId: "optNo001",
                }),
            ],
        };

        expect(buildSurveyCompletionCounts({ context })).toEqual({
            total: 2,
            completeValid: 1,
            needsUpdate: 0,
            notStarted: 1,
            inProgress: 0,
        });
    });
});
