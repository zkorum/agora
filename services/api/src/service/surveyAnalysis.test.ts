import { describe, expect, it } from "vitest";
import {
    deriveSurveyGateStatusForAnalysis,
    isSurveyGateStatusEligibleForAnalysis,
    shouldRecomputeAnalysisForSurveyConfigChange,
    shouldRecomputeAnalysisForSurveyTransition,
    validateSurveyAnswerForAnalysis,
    type SurveyQuestionAnalysisRecord,
    type SurveyStoredAnswerAnalysisRecord,
} from "@/shared-backend/surveyAnalysis.js";

const requiredChoiceQuestion: SurveyQuestionAnalysisRecord = {
    questionId: 1,
    questionType: "choice",
    currentSemanticVersion: 2,
    isRequired: true,
    constraints: {
        type: "choice",
        minSelections: 1,
        maxSelections: 1,
    },
    optionSlugIds: ["yes", "no"],
};

const optionalChoiceQuestion: SurveyQuestionAnalysisRecord = {
    questionId: 2,
    questionType: "choice",
    currentSemanticVersion: 1,
    isRequired: false,
    constraints: {
        type: "choice",
        minSelections: 1,
        maxSelections: 1,
    },
    optionSlugIds: ["a", "b"],
};

describe("validateSurveyAnswerForAnalysis", () => {
    it("marks facilitator-invalidated answers as stale when semantic versions diverge", () => {
        const answer: SurveyStoredAnswerAnalysisRecord = {
            answeredQuestionSemanticVersion: 1,
            optionSlugIds: ["yes"],
        };

        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredChoiceQuestion,
                answer,
            }),
        ).toBe(false);
    });
});

describe("deriveSurveyGateStatusForAnalysis", () => {
    it("returns complete_valid when all required answers are current and valid", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [requiredChoiceQuestion],
                answersByQuestionId: new Map([
                    [
                        requiredChoiceQuestion.questionId,
                        {
                            answeredQuestionSemanticVersion: 2,
                            optionSlugIds: ["yes"],
                        },
                    ],
                ]),
                withdrawnAt: null,
            }),
        ).toBe("complete_valid");
    });

    it("returns needs_update when a previously complete answer becomes stale", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [requiredChoiceQuestion],
                answersByQuestionId: new Map([
                    [
                        requiredChoiceQuestion.questionId,
                        {
                            answeredQuestionSemanticVersion: 1,
                            optionSlugIds: ["yes"],
                        },
                    ],
                ]),
                withdrawnAt: null,
            }),
        ).toBe("needs_update");
    });

    it("treats untouched optional-only surveys as not_started", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [optionalChoiceQuestion],
                answersByQuestionId: new Map(),
                withdrawnAt: null,
            }),
        ).toBe("not_started");
    });

    it("keeps a mixed survey in progress until the optional question has a response", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [requiredChoiceQuestion, optionalChoiceQuestion],
                answersByQuestionId: new Map([
                    [
                        requiredChoiceQuestion.questionId,
                        {
                            answeredQuestionSemanticVersion:
                                requiredChoiceQuestion.currentSemanticVersion,
                            optionSlugIds: ["yes"],
                        },
                    ],
                ]),
                withdrawnAt: null,
            }),
        ).toBe("in_progress");
    });

    it("treats optional-only surveys as complete once the optional question is passed", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [optionalChoiceQuestion],
                answersByQuestionId: new Map([
                    [
                        optionalChoiceQuestion.questionId,
                        {
                            answeredQuestionSemanticVersion: 1,
                            optionSlugIds: [],
                        },
                    ],
                ]),
                withdrawnAt: null,
            }),
        ).toBe("complete_valid");
    });

    it("does not require updates for stale optional answers", () => {
        expect(
            deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions: [
                    {
                        ...optionalChoiceQuestion,
                        currentSemanticVersion: 2,
                    },
                ],
                answersByQuestionId: new Map([
                    [
                        optionalChoiceQuestion.questionId,
                        {
                            answeredQuestionSemanticVersion: 1,
                            optionSlugIds: ["a"],
                        },
                    ],
                ]),
                withdrawnAt: null,
            }),
        ).toBe("complete_valid");
    });
});

describe("analysis eligibility helpers", () => {
    it("treats only no_survey and complete_valid as analysis-eligible", () => {
        expect(
            isSurveyGateStatusEligibleForAnalysis({
                surveyGateStatus: "no_survey",
            }),
        ).toBe(true);
        expect(
            isSurveyGateStatusEligibleForAnalysis({
                surveyGateStatus: "complete_valid",
            }),
        ).toBe(true);
        expect(
            isSurveyGateStatusEligibleForAnalysis({
                surveyGateStatus: "withdrawn",
            }),
        ).toBe(false);
        expect(
            isSurveyGateStatusEligibleForAnalysis({
                surveyGateStatus: "needs_update",
            }),
        ).toBe(false);
    });

    it("recomputes analysis when eligibility changes because a survey is withdrawn or invalidated", () => {
        expect(
            shouldRecomputeAnalysisForSurveyTransition({
                previousSurveyGateStatus: "complete_valid",
                nextSurveyGateStatus: "withdrawn",
            }),
        ).toBe(true);
        expect(
            shouldRecomputeAnalysisForSurveyTransition({
                previousSurveyGateStatus: "complete_valid",
                nextSurveyGateStatus: "needs_update",
            }),
        ).toBe(true);
    });

    it("does not recompute analysis when survey status changes but eligibility does not", () => {
        expect(
            shouldRecomputeAnalysisForSurveyTransition({
                previousSurveyGateStatus: "not_started",
                nextSurveyGateStatus: "in_progress",
            }),
        ).toBe(false);
        expect(
            shouldRecomputeAnalysisForSurveyTransition({
                previousSurveyGateStatus: "complete_valid",
                nextSurveyGateStatus: "complete_valid",
            }),
        ).toBe(false);
    });

    it("recomputes analysis only when survey completion requirements change", () => {
        expect(
            shouldRecomputeAnalysisForSurveyConfigChange({
                previousRequiresSurvey: false,
                nextRequiresSurvey: true,
                didQuestionEligibilityChange: true,
            }),
        ).toBe(true);
        expect(
            shouldRecomputeAnalysisForSurveyConfigChange({
                previousRequiresSurvey: true,
                nextRequiresSurvey: false,
                didQuestionEligibilityChange: true,
            }),
        ).toBe(true);
        expect(
            shouldRecomputeAnalysisForSurveyConfigChange({
                previousRequiresSurvey: false,
                nextRequiresSurvey: false,
                didQuestionEligibilityChange: true,
            }),
        ).toBe(false);
        expect(
            shouldRecomputeAnalysisForSurveyConfigChange({
                previousRequiresSurvey: true,
                nextRequiresSurvey: true,
                didQuestionEligibilityChange: false,
            }),
        ).toBe(false);
    });
});
