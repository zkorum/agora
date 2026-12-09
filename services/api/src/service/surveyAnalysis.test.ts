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

const requiredIntegerFreeTextQuestion: SurveyQuestionAnalysisRecord = {
    questionId: 3,
    questionType: "free_text",
    currentSemanticVersion: 1,
    isRequired: true,
    constraints: {
        type: "free_text",
        inputMode: "integer",
        minValue: 1,
        maxValue: 120,
    },
    optionSlugIds: [],
};

const requiredRichTextQuestion: SurveyQuestionAnalysisRecord = {
    questionId: 4,
    questionType: "free_text",
    currentSemanticVersion: 1,
    isRequired: true,
    constraints: {
        type: "free_text",
        inputMode: "rich_text",
        maxPlainTextLength: 1,
        maxHtmlLength: 100,
    },
    optionSlugIds: [],
};

describe("validateSurveyAnswerForAnalysis", () => {
    it("marks facilitator-invalidated answers as stale when semantic versions diverge", () => {
        const answer: SurveyStoredAnswerAnalysisRecord = {
            answeredQuestionSemanticVersion: 1,
            textValueHtml: null,
            textValuePlainText: null,
            optionSlugIds: ["yes"],
        };

        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredChoiceQuestion,
                answer,
            }),
        ).toBe(false);
    });

    it("accepts integer free-text answers only when they are in range", () => {
        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredIntegerFreeTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "34",
                    textValuePlainText: "34",
                    optionSlugIds: [],
                },
            }),
        ).toBe(true);

        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredIntegerFreeTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "0",
                    textValuePlainText: "0",
                    optionSlugIds: [],
                },
            }),
        ).toBe(false);

        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredIntegerFreeTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "34.5",
                    textValuePlainText: "34.5",
                    optionSlugIds: [],
                },
            }),
        ).toBe(false);
    });

    it("applies rich-text limits to grapheme clusters", () => {
        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredRichTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "<p>👨‍👩‍👧‍👦</p>",
                    textValuePlainText: "👨‍👩‍👧‍👦",
                    optionSlugIds: [],
                },
            }),
        ).toBe(true);
    });

    it("counts canonical plain-text list markers toward rich-text limits", () => {
        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredRichTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "<ul><li><p>A</p></li></ul>",
                    textValuePlainText: "- A",
                    optionSlugIds: [],
                },
            }),
        ).toBe(false);
    });

    it("rejects rich-text answers without visible text", () => {
        expect(
            validateSurveyAnswerForAnalysis({
                question: requiredRichTextQuestion,
                answer: {
                    answeredQuestionSemanticVersion: 1,
                    textValueHtml: "<p>\u200B</p>",
                    textValuePlainText: "\u200B",
                    optionSlugIds: [],
                },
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
                            textValueHtml: null,
                            textValuePlainText: null,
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
                            textValueHtml: null,
                            textValuePlainText: null,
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
                            textValueHtml: null,
                            textValuePlainText: null,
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
                            textValueHtml: null,
                            textValuePlainText: null,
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
                            textValueHtml: null,
                            textValuePlainText: null,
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
