import type { FastifyRequest } from "fastify";
import type {
    SurveyAnswerRecovery,
    SurveyAnswerSaveResponse,
    SurveyResponseWithdrawResponse,
} from "@/shared/types/dto.js";
import type {
    SurveyConfig,
    SurveyQuestionFormItem,
    SurveyQuestionOption,
} from "@/shared/types/zod.js";

export function acceptsSurveyWriteIns(request: FastifyRequest): boolean {
    return request.headers["x-agora-survey-write-ins"] === "1";
}

// Older Vue clients strictly validate options and answers. Omitting the
// write-in fields also lets their saves preserve the current setting and text.
function legacySurveyOption<T extends SurveyQuestionOption>({
    allowsText: _allowsText,
    ...option
}: T) {
    return option;
}

export function legacySurveyConfig(config: SurveyConfig): SurveyConfig {
    return {
        questions: config.questions.map((question) => ({
            ...question,
            options: question.options.map(legacySurveyOption),
        })),
    };
}

export function legacySurveyQuestion<T extends SurveyQuestionFormItem>({
    options,
    currentAnswer,
    ...question
}: T) {
    return {
        ...question,
        options: options.map(legacySurveyOption),
        currentAnswer: currentAnswer && {
            questionType: currentAnswer.questionType,
            optionSlugIds: currentAnswer.optionSlugIds,
        },
    };
}

function legacyRecovery(recovery: SurveyAnswerRecovery): SurveyAnswerRecovery {
    if (recovery.kind !== "survey") return recovery;
    return {
        ...recovery,
        form: {
            ...recovery.form,
            questions: recovery.form.questions.map(legacySurveyQuestion),
        },
    };
}

export function legacySurveySave(
    result: SurveyAnswerSaveResponse,
): SurveyAnswerSaveResponse {
    if (!result.success) {
        return result.reason === "survey_changed"
            ? { ...result, recovery: legacyRecovery(result.recovery) }
            : result;
    }
    return {
        ...result,
        savedQuestion: legacySurveyQuestion(result.savedQuestion),
        recovery: result.recovery && legacyRecovery(result.recovery),
    };
}

export function legacySurveyWithdrawal(
    result: SurveyResponseWithdrawResponse,
): SurveyResponseWithdrawResponse {
    return result.success
        ? { ...result, recovery: legacyRecovery(result.recovery) }
        : result;
}
