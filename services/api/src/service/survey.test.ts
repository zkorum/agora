import { beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type {
    ActiveSurveyQuestionRecord,
    StoredSurveyAnswer,
    SurveyParticipantState,
} from "./survey.js";

process.env.NODE_ENV = "test";
process.env.CORS_ORIGIN_LIST = "http://localhost:9000";
process.env.PEPPERS = Buffer.from("0123456789abcdef0123456789abcdef").toString(
    "base64",
);
process.env.VERIFICATOR_SVC_BASE_URL = "http://localhost:3000";

const { checkConversationParticipationMock } = vi.hoisted(() => ({
    checkConversationParticipationMock: vi.fn(),
}));

vi.mock("./participationGate.js", () => ({
    checkConversationParticipation: checkConversationParticipationMock,
}));

const surveyModulePromise = import("./survey.js");

function createSurveyDbStub() {
    const db = drizzle.mock();
    return { db, transactionMock: vi.spyOn(db, "transaction") };
}

function createChoiceQuestion({
    id,
    slugId,
    isRequired,
    displayOrder,
}: {
    id: number;
    slugId: string;
    isRequired: boolean;
    displayOrder: number;
}): ActiveSurveyQuestionRecord {
    return {
        id,
        slugId,
        questionType: "choice",
        choiceDisplay: "auto",
        currentSemanticVersion: 1,
        displayOrder,
        isRequired,
        isPublicAggregateSuppressionEnabled: false,
        questionText: slugId,
        constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
        options: [
            {id: 1, slugId: "yes", displayOrder: 0, optionText: "Yes"},
            {id: 2, slugId: "no", displayOrder: 1, optionText: "No"},
        ],
    };
}

function createPassedAnswer({
    question,
}: {
    question: ActiveSurveyQuestionRecord;
}): StoredSurveyAnswer {
    return {
        answerId: question.id * 100,
        answeredQuestionSemanticVersion: question.currentSemanticVersion,
        optionSlugIds: [],
    };
}

function createSurveyState({
    questions,
    answersByQuestionId = new Map(),
}: {
    questions: ActiveSurveyQuestionRecord[];
    answersByQuestionId?: Map<number, StoredSurveyAnswer>;
}): SurveyParticipantState {
    return {
        activeSurveyConfig: {
            id: 1,
            currentRevision: 1,
            questions,
        },
        response: undefined,
        answersByQuestionId,
    };
}

describe("survey eligibility and participant routing", () => {
    it("requires an explicit response even when every question is optional", async () => {
        const { deriveSurveyGate } = await surveyModulePromise;
        const optionalQuestion = createChoiceQuestion({
            id: 1,
            slugId: "optional-question",
            isRequired: false,
            displayOrder: 0,
        });

        const result = deriveSurveyGate({
            surveyState: createSurveyState({
                questions: [optionalQuestion],
            }),
            participantId: "participant-1",
        });

        expect(result.canParticipate).toBe(false);
        expect(result.status).toBe("not_started");
    });

    it("routes to the first untouched optional question before later required questions", async () => {
        const { deriveWalkthroughStatus } = await surveyModulePromise;
        const optionalQuestion = createChoiceQuestion({
            id: 1,
            slugId: "optional-first",
            isRequired: false,
            displayOrder: 0,
        });
        const requiredQuestion = createChoiceQuestion({
            id: 2,
            slugId: "required-second",
            isRequired: true,
            displayOrder: 1,
        });

        const result = deriveWalkthroughStatus({
            activity: createSurveyState({
                questions: [optionalQuestion, requiredQuestion],
            }),
            project: undefined,
        });

        expect(result.routeResolution).toEqual({
            kind: "question",
            questionSlugId: "optional-first",
        });
    });

    it("routes to the required question once the earlier optional question is passed", async () => {
        const { deriveWalkthroughStatus } = await surveyModulePromise;
        const optionalQuestion = createChoiceQuestion({
            id: 1,
            slugId: "optional-first",
            isRequired: false,
            displayOrder: 0,
        });
        const requiredQuestion = createChoiceQuestion({
            id: 2,
            slugId: "required-second",
            isRequired: true,
            displayOrder: 1,
        });

        const result = deriveWalkthroughStatus({
            activity: createSurveyState({
                questions: [optionalQuestion, requiredQuestion],
                answersByQuestionId: new Map([
                    [
                        optionalQuestion.id,
                        createPassedAnswer({ question: optionalQuestion }),
                    ],
                ]),
            }),
            project: undefined,
        });

        expect(result.routeResolution).toEqual({
            kind: "question",
            questionSlugId: "required-second",
        });
    });
});

describe("deriveSurveyQuestionFormItem", () => {
    it("does not require updates for optional answers after semantic changes", async () => {
        const { deriveSurveyQuestionFormItem } = await surveyModulePromise;
        const optionalQuestion = {
            ...createChoiceQuestion({
                id: 1,
                slugId: "optional-question",
                isRequired: false,
                displayOrder: 0,
            }),
            currentSemanticVersion: 2,
        };

        const formItem = deriveSurveyQuestionFormItem({
            question: optionalQuestion,
            storedAnswer: {
                answerId: 10,
                answeredQuestionSemanticVersion: 1,
                optionSlugIds: ["yes"],
            },
        });

        expect(formItem.isStale).toBe(false);
        expect(formItem.isCurrentAnswerValid).toBe(true);
        expect(formItem.currentAnswer).toEqual({
            questionType: "choice",
            optionSlugIds: ["yes"],
        });
    });

    it("keeps unanswered required questions required", async () => {
        const { deriveSurveyQuestionFormItem } = await surveyModulePromise;
        const requiredQuestion = createChoiceQuestion({
            id: 1,
            slugId: "required-question",
            isRequired: true,
            displayOrder: 0,
        });

        const formItem = deriveSurveyQuestionFormItem({
            question: requiredQuestion,
            storedAnswer: undefined,
        });

        expect(formItem.isRequired).toBe(true);
        expect(formItem.isMissingRequired).toBe(true);
    });
});

describe("saveSurveyAnswer", () => {
    beforeEach(() => {
        checkConversationParticipationMock.mockReset();
    });

    it("uses shared participation checks without requiring a completed survey", async () => {
        const { saveSurveyAnswer } = await surveyModulePromise;
        const { db, transactionMock } = createSurveyDbStub();

        checkConversationParticipationMock.mockResolvedValue({
            success: false,
            reason: "account_required",
        });

        const result = await saveSurveyAnswer({
            db,
            conversationSlugId: "conv-1",
            questionSlugId: "question-1",
            expectedQuestionSemanticVersion: 1,
            knownSurveyRevision: 1,
            answer: null,
            didWrite: "did:test:1",
            userAgent: "Vitest",
            now: new Date("2026-01-01T00:00:00.000Z"),
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: () => Promise.resolve(undefined),
        });

        expect(result).toEqual({
            success: false,
            reason: "account_required",
        });
        expect(checkConversationParticipationMock).toHaveBeenCalledWith({
            db,
            conversationSlugId: "conv-1",
            didWrite: "did:test:1",
            userAgent: "Vitest",
            now: new Date("2026-01-01T00:00:00.000Z"),
            currentDisplayLanguage: "en",
            requireCompletedSurvey: false,
        });
        expect(transactionMock).not.toHaveBeenCalled();
    });
});

describe("withdrawSurveyResponse", () => {
    beforeEach(() => {
        checkConversationParticipationMock.mockReset();
    });

    it("reuses the shared participation gate before withdrawing", async () => {
        const { withdrawSurveyResponse } = await surveyModulePromise;
        const { db, transactionMock } = createSurveyDbStub();

        checkConversationParticipationMock.mockResolvedValue({
            success: false,
            reason: "account_required",
        });

        const result = await withdrawSurveyResponse({
            db,
            conversationSlugId: "conv-2",
            didWrite: "did:test:2",
            userAgent: "Vitest",
            now: new Date("2026-01-02T00:00:00.000Z"),
            currentDisplayLanguage: "es",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: () => Promise.resolve(undefined),
        });

        expect(result).toEqual({
            success: false,
            reason: "account_required",
        });
        expect(checkConversationParticipationMock).toHaveBeenCalledWith({
            db,
            conversationSlugId: "conv-2",
            didWrite: "did:test:2",
            userAgent: "Vitest",
            now: new Date("2026-01-02T00:00:00.000Z"),
            currentDisplayLanguage: "es",
            requireCompletedSurvey: false,
            skipClosedCheck: true,
        });
        expect(transactionMock).not.toHaveBeenCalled();
    });
});
