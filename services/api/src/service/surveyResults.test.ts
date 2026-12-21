import { expect, it } from "vitest";
import {
    buildSurveyAggregateResultRows,
    buildSurveyCompletionCounts,
    type SurveyResultsContext,
} from "./surveyResults.js";
import {
    deriveSurveyGate,
    type ActiveSurveyConfigRecord,
    type SurveyParticipantState,
} from "./surveyParticipation.js";

type Response =
    | { choice: "bike" | "other"; text?: string; version?: number }
    | "withdrawn"
    | "empty";

function results({
    responses,
    suppress = false,
}: {
    responses: Response[];
    suppress?: boolean;
}): SurveyResultsContext {
    const config: ActiveSurveyConfigRecord = {
        id: 1,
        currentRevision: 2,
        questions: [
            {
                id: 11,
                slugId: "travel",
                bookmarkSlugId: "travel",
                publicId: "3110077e-2578-4bba-b2ae-f87c22763736",
                questionType: "choice",
                choiceDisplay: "auto",
                currentSemanticVersion: 2,
                displayOrder: 0,
                isRequired: true,
                isPublicAggregateSuppressionEnabled: suppress,
                questionText: "How do you commute?",
                constraints: {
                    type: "choice",
                    minSelections: 1,
                    maxSelections: 1,
                },
                options: [
                    {
                        id: 101,
                        slugId: "bike",
                        optionText: "Bike",
                        displayOrder: 0,
                        allowsText: false,
                    },
                    {
                        id: 102,
                        slugId: "other",
                        optionText: "Other",
                        displayOrder: 1,
                        allowsText: true,
                    },
                ],
            },
        ],
    };
    const now = new Date("2026-01-01");
    const participantStates = responses.map((response, index) => {
        const id = index + 1;
        const participantId = String(id);
        const surveyState: SurveyParticipantState = {
            activeSurveyConfig: config,
            response: {
                id,
                createdAt: now,
                updatedAt: now,
                completedAt: typeof response === "object" ? now : null,
                withdrawnAt: response === "withdrawn" ? now : null,
            },
            answersByQuestionId: new Map(),
        };
        if (typeof response === "object")
            surveyState.answersByQuestionId.set(11, {
                answerId: id,
                answeredQuestionSemanticVersion: response.version ?? 2,
                optionSlugIds: [response.choice],
                optionTextValues: response.text
                    ? { other: response.text }
                    : undefined,
            });
        return {
            participantId,
            surveyState,
            surveyGate: deriveSurveyGate({ surveyState, participantId }),
        };
    });
    return {
        activeSurveyConfig: config,
        participantStates,
        participantIds: new Set(participantStates.map((p) => p.participantId)),
    };
}

it("counts Other once per respondent without exposing text even to the owner", () => {
    const context = results({
        responses: [
            { choice: "other", text: "Train" },
            { choice: "other", text: "Bus" },
            { choice: "other" },
        ],
    });
    const result = buildSurveyAggregateResultRows({
        context,
        includeFullRows: true,
    });
    for (const rows of [result.suppressedRows, result.fullRows]) {
        expect(rows).toMatchObject([
            { option: "Bike", count: 0, isSuppressed: false },
            {
                option: "Other",
                count: 3,
                isSuppressed: false,
                isPublicAggregateSuppressionEnabled: false,
            },
        ]);
        expect(JSON.stringify(rows)).not.toMatch(/Train|Bus/);
    }
});

it("suppresses the whole public question for a small nonzero cell but allows zero", () => {
    const bikes = Array.from(
        { length: 5 },
        (): Response => ({ choice: "bike" }),
    );
    const unanimous = results({ responses: bikes, suppress: true });
    expect(
        buildSurveyAggregateResultRows({
            context: unanimous,
            includeFullRows: false,
        }).suppressedRows,
    ).toMatchObject([{ count: 5 }, { count: 0, isSuppressed: false }]);
    const context = results({
        responses: [...bikes, { choice: "other" }],
        suppress: true,
    });
    const { fullRows, suppressedRows } = buildSurveyAggregateResultRows({
        context,
        includeFullRows: true,
    });
    expect(fullRows.map((row) => row.count)).toEqual([5, 1]);
    expect(suppressedRows).toHaveLength(2);
    for (const row of suppressedRows)
        expect(row).toMatchObject({
            scope: "overall",
            isSuppressed: true,
            suppressionReason: "count_below_threshold",
            count: undefined,
            percentage: undefined,
            respondentCount: undefined,
        });
});

it("excludes survey-only responders and counts withdrawals and untouched voters as not started", () => {
    const context = results({
        responses: [
            { choice: "bike" },
            { choice: "bike", version: 1 },
            "empty",
            "withdrawn",
            { choice: "other" },
        ],
    });
    context.participantIds.delete("5");
    context.participantIds.add("untouched");
    expect(buildSurveyCompletionCounts({ context })).toEqual({
        total: 5,
        completeValid: 1,
        needsUpdate: 1,
        notStarted: 3,
        inProgress: 0,
    });
    expect(
        buildSurveyAggregateResultRows({ context, includeFullRows: true })
            .fullRows,
    ).toMatchObject([
        { option: "Bike", count: 1 },
        { option: "Other", count: 0 },
    ]);
});
