import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    surveyAnswerTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    surveyResponseTable,
} from "@/shared-backend/schema.js";
import type { SurveyGateStatus as InternalSurveyGateStatus } from "@/shared-backend/surveyAnalysis.js";
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
import {
    zodSurveyQuestionConstraints,
    type SurveyAnswerDraft,
    type SurveyAnswerSubmission,
    type SurveyChoiceDisplay,
    type SurveyQuestionConfig,
    type SurveyQuestionConstraints,
    type SurveyQuestionFormItem,
    type SurveyQuestionType,
} from "@/shared/types/zod.js";
import {
    loadParticipantProjectSurvey,
    loadSurveyDefinitions,
    participantSurveyRecovery,
    participantSurveyStatus,
    type SurveyConversationLookup,
} from "./participantProjectSurvey.js";
import {
    groupSurveyAnswerOptionRows,
    loadSurveyAnswerOptionRows,
} from "./surveyAnswerOptions.js";

interface InternalSurveyGateSummary {
    hasSurvey: boolean;
    canParticipate: boolean;
    status: InternalSurveyGateStatus;
}

export interface ActiveSurveyOptionRecord {
    id: number;
    slugId: string;
    currentContentId?: number | null;
    displayOrder: number;
    optionText: string;
    allowsText?: boolean;
    sourceLanguageCode?: string | null;
    sourceLanguageConfidence?: number | null;
}

export interface ActiveSurveyQuestionRecord {
    id: number;
    slugId: string;
    questionType: SurveyQuestionType;
    choiceDisplay: SurveyChoiceDisplay;
    currentContentId?: number | null;
    currentSemanticVersion: number;
    displayOrder: number;
    isRequired: boolean;
    isPublicAggregateSuppressionEnabled: boolean;
    questionText: string;
    constraints: SurveyQuestionConstraints;
    sourceLanguageCode?: string | null;
    sourceLanguageConfidence?: number | null;
    options: ActiveSurveyOptionRecord[];
}

export interface ActiveSurveyConfigRecord {
    id: number;
    currentRevision: number;
    questions: ActiveSurveyQuestionRecord[];
}

export interface StoredSurveyAnswer {
    answerId: number;
    answeredQuestionSemanticVersion: number;
    optionSlugIds: string[];
    optionTextValues?: Record<string, string>;
}

export interface SurveyParticipantState {
    activeSurveyConfig: ActiveSurveyConfigRecord | undefined;
    response:
        | {
              id: number;
              createdAt: Date;
              updatedAt: Date;
              completedAt: Date | null;
              withdrawnAt: Date | null;
          }
        | undefined;
    answersByQuestionId: Map<number, StoredSurveyAnswer>;
}

async function loadSurveyAnswers({
    db,
    surveyResponseId,
}: {
    db: PostgresJsDatabase;
    surveyResponseId: number;
}): Promise<Map<number, StoredSurveyAnswer>> {
    const answerRows = await db
        .select({
            answerId: surveyAnswerTable.id,
            surveyQuestionId: surveyAnswerTable.surveyQuestionId,
            answeredQuestionSemanticVersion:
                surveyAnswerTable.answeredQuestionSemanticVersion,
        })
        .from(surveyAnswerTable)
        .where(
            and(
                eq(surveyAnswerTable.surveyResponseId, surveyResponseId),
                isNull(surveyAnswerTable.deletedAt),
            ),
        );
    const rows = await loadSurveyAnswerOptionRows({
        db,
        answerIds: answerRows.map((answer) => answer.answerId),
        includeWriteIns: true,
    });
    const optionsByAnswerId = groupSurveyAnswerOptionRows(rows);
    const texts = new Map<number, Record<string, string>>();
    for (const { answerId, optionSlugId, writeIn } of rows) {
        if (writeIn)
            texts.set(answerId, {
                ...texts.get(answerId),
                [optionSlugId]: writeIn,
            });
    }
    return new Map(
        answerRows.map((answer) => [
            answer.surveyQuestionId,
            {
                answerId: answer.answerId,
                answeredQuestionSemanticVersion:
                    answer.answeredQuestionSemanticVersion,
                optionSlugIds: optionsByAnswerId.get(answer.answerId) ?? [],
                optionTextValues: texts.get(answer.answerId),
            },
        ]),
    );
}

export function surveyQuestionToConfig({
    question,
}: {
    question: ActiveSurveyQuestionRecord;
}) {
    return {
        questionSlugId: question.slugId,
        questionText: question.questionText,
        isRequired: question.isRequired,
        displayOrder: question.displayOrder,
        questionType: question.questionType,
        choiceDisplay: question.choiceDisplay,
        isPublicAggregateSuppressionEnabled:
            question.isPublicAggregateSuppressionEnabled,
        constraints: question.constraints,
        options: question.options.map((option) => ({
            optionSlugId: option.slugId,
            optionText: option.optionText,
            allowsText: option.allowsText,
            displayOrder: option.displayOrder,
        })),
    } satisfies SurveyQuestionConfig;
}

export function validateSurveyAnswer({
    question,
    answer,
}: {
    question: ActiveSurveyQuestionRecord;
    answer: SurveyAnswerSubmission;
}): boolean {
    return isValidSurveySelection({
        selected: answer.optionSlugIds,
        available: question.options.map((option) => option.slugId),
        ...question.constraints,
    });
}

function activityAnswerState({
    question,
    storedAnswer,
}: {
    question: ActiveSurveyQuestionRecord;
    storedAnswer: StoredSurveyAnswer | undefined;
}) {
    const isPassed =
        !question.isRequired && storedAnswer?.optionSlugIds.length === 0;
    const candidateAnswer: SurveyAnswerDraft | undefined =
        storedAnswer === undefined || isPassed
            ? undefined
            : {
                  questionType: "choice",
                  optionSlugIds: storedAnswer.optionSlugIds,
                  optionTextValues: storedAnswer.optionTextValues,
              };
    const valid =
        candidateAnswer !== undefined &&
        validateSurveyAnswer({
            question,
            answer: candidateAnswer,
        });
    const isStale =
        question.isRequired &&
        storedAnswer !== undefined &&
        !isPassed &&
        (storedAnswer.answeredQuestionSemanticVersion !==
            question.currentSemanticVersion ||
            !valid);
    const currentAnswer = isStale ? undefined : candidateAnswer;
    const isCurrentAnswerValid = valid && !isStale;

    return {
        questionSlugId: question.slugId,
        isRequired: question.isRequired,
        currentAnswer,
        isPassed,
        isMissingRequired:
            question.isRequired && !isCurrentAnswerValid && !isStale,
        isStale,
        isCurrentAnswerValid,
        currentSemanticVersion: question.currentSemanticVersion,
        answeredQuestionSemanticVersion: isStale
            ? undefined
            : storedAnswer?.answeredQuestionSemanticVersion,
    };
}

export function deriveSurveyQuestionFormItem(
    input: Parameters<typeof activityAnswerState>[0],
): SurveyQuestionFormItem {
    return {
        ...surveyQuestionToConfig({ question: input.question }),
        scope: "activity",
        ...activityAnswerState(input),
    };
}

export function deriveSurveyGate({
    surveyState,
    participantId,
}: {
    surveyState: SurveyParticipantState;
    participantId: string | undefined;
}): InternalSurveyGateSummary {
    if (!surveyState.activeSurveyConfig?.questions.length) {
        return { hasSurvey: false, canParticipate: true, status: "no_survey" };
    }
    if (participantId === undefined) {
        return {
            hasSurvey: true,
            canParticipate: false,
            status: "not_started",
        };
    }
    if (
        surveyState.response?.withdrawnAt !== undefined &&
        surveyState.response.withdrawnAt !== null
    ) {
        return { hasSurvey: true, canParticipate: false, status: "withdrawn" };
    }
    return deriveWalkthroughStatus({
        activity: surveyState,
        project: undefined,
    }).surveyGate;
}

export function deriveWalkthroughStatus({
    activity,
    project,
}: {
    activity: SurveyParticipantState;
    project: Awaited<ReturnType<typeof loadParticipantProjectSurvey>>;
}) {
    const config = activity.activeSurveyConfig;
    return participantSurveyStatus({
        project,
        activityQuestions:
            config?.questions.map((question) =>
                activityAnswerState({
                    question,
                    storedAnswer: activity.answersByQuestionId.get(question.id),
                }),
            ) ?? [],
    });
}

export async function getActiveSurveyConfigRecord({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}): Promise<ActiveSurveyConfigRecord | undefined> {
    const surveyConfigRows = await db
        .select({
            id: surveyConfigTable.id,
            currentRevision: surveyConfigTable.currentRevision,
        })
        .from(surveyConfigTable)
        .where(
            and(
                eq(surveyConfigTable.conversationId, conversationId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .limit(1);

    const surveyConfig = surveyConfigRows.at(0);
    if (surveyConfig === undefined) {
        return undefined;
    }
    return await loadActivitySurveyQuestions({ db, surveyConfig });
}

async function loadActivitySurveyQuestions({
    db,
    surveyConfig,
}: {
    db: PostgresJsDatabase;
    surveyConfig: Pick<ActiveSurveyConfigRecord, "id" | "currentRevision">;
}): Promise<ActiveSurveyConfigRecord> {
    const questionRows = await db
        .select({
            questionId: surveyQuestionTable.id,
            questionSlugId: surveyQuestionTable.slugId,
            questionType: surveyQuestionTable.questionType,
            choiceDisplay: surveyQuestionTable.choiceDisplay,
            currentContentId: surveyQuestionTable.currentContentId,
            currentSemanticVersion: surveyQuestionTable.currentSemanticVersion,
            displayOrder: surveyQuestionTable.displayOrder,
            isRequired: surveyQuestionTable.isRequired,
            isPublicAggregateSuppressionEnabled:
                surveyQuestionTable.isPublicAggregateSuppressionEnabled,
            questionText: surveyQuestionContentTable.questionText,
            constraints: surveyQuestionContentTable.constraints,
            sourceLanguageCode: surveyQuestionContentTable.sourceLanguageCode,
            sourceLanguageConfidence:
                surveyQuestionContentTable.sourceLanguageConfidence,
        })
        .from(surveyQuestionTable)
        .innerJoin(
            surveyQuestionContentTable,
            eq(
                surveyQuestionTable.currentContentId,
                surveyQuestionContentTable.id,
            ),
        )
        .where(
            and(
                eq(surveyQuestionTable.surveyConfigId, surveyConfig.id),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        )
        .orderBy(asc(surveyQuestionTable.displayOrder));

    const questionIds = questionRows.map((question) => question.questionId);
    const optionRows =
        questionIds.length === 0
            ? []
            : await db
                  .select({
                      questionId: surveyQuestionOptionTable.surveyQuestionId,
                      optionId: surveyQuestionOptionTable.id,
                      optionSlugId: surveyQuestionOptionTable.slugId,
                      allowsText: surveyQuestionOptionTable.allowsText,
                      currentContentId:
                          surveyQuestionOptionTable.currentContentId,
                      displayOrder: surveyQuestionOptionTable.displayOrder,
                      optionText: surveyQuestionOptionContentTable.optionText,
                      sourceLanguageCode:
                          surveyQuestionOptionContentTable.sourceLanguageCode,
                      sourceLanguageConfidence:
                          surveyQuestionOptionContentTable.sourceLanguageConfidence,
                  })
                  .from(surveyQuestionOptionTable)
                  .innerJoin(
                      surveyQuestionOptionContentTable,
                      eq(
                          surveyQuestionOptionTable.currentContentId,
                          surveyQuestionOptionContentTable.id,
                      ),
                  )
                  .where(
                      and(
                          inArray(
                              surveyQuestionOptionTable.surveyQuestionId,
                              questionIds,
                          ),
                          isNotNull(surveyQuestionOptionTable.currentContentId),
                      ),
                  )
                  .orderBy(asc(surveyQuestionOptionTable.displayOrder));

    const optionsByQuestionId = new Map<number, ActiveSurveyOptionRecord[]>();
    for (const option of optionRows) {
        const existingOptions =
            optionsByQuestionId.get(option.questionId) ?? [];
        existingOptions.push({
            id: option.optionId,
            slugId: option.optionSlugId,
            allowsText: option.allowsText,
            currentContentId: option.currentContentId,
            displayOrder: option.displayOrder,
            optionText: option.optionText,
            sourceLanguageCode: option.sourceLanguageCode,
            sourceLanguageConfidence: option.sourceLanguageConfidence,
        });
        optionsByQuestionId.set(option.questionId, existingOptions);
    }

    return {
        id: surveyConfig.id,
        currentRevision: surveyConfig.currentRevision,
        questions: questionRows.map((question) => ({
            id: question.questionId,
            slugId: question.questionSlugId,
            questionType: question.questionType,
            choiceDisplay: question.choiceDisplay,
            currentContentId: question.currentContentId,
            currentSemanticVersion: question.currentSemanticVersion,
            displayOrder: question.displayOrder,
            isRequired: question.isRequired,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
            questionText: question.questionText,
            constraints: zodSurveyQuestionConstraints.parse(
                question.constraints,
            ),
            sourceLanguageCode: question.sourceLanguageCode,
            sourceLanguageConfidence: question.sourceLanguageConfidence,
            options: optionsByQuestionId.get(question.questionId) ?? [],
        })),
    };
}

export async function loadSurveyParticipantState({
    db,
    conversationId,
    participantId,
    activeSurveyConfig,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    participantId: string | undefined;
    activeSurveyConfig: ActiveSurveyConfigRecord | undefined;
}): Promise<SurveyParticipantState> {
    if (activeSurveyConfig === undefined || participantId === undefined) {
        return {
            activeSurveyConfig,
            response: undefined,
            answersByQuestionId: new Map(),
        };
    }

    const responseRows = await db
        .select({
            id: surveyResponseTable.id,
            createdAt: surveyResponseTable.createdAt,
            updatedAt: surveyResponseTable.updatedAt,
            completedAt: surveyResponseTable.completedAt,
            withdrawnAt: surveyResponseTable.withdrawnAt,
        })
        .from(surveyResponseTable)
        .where(
            and(
                eq(surveyResponseTable.conversationId, conversationId),
                eq(surveyResponseTable.participantId, participantId),
            ),
        )
        .limit(1);
    const response = responseRows.at(0);

    if (response === undefined) {
        return {
            activeSurveyConfig,
            response: undefined,
            answersByQuestionId: new Map(),
        };
    }

    if (response.withdrawnAt !== null) {
        return {
            activeSurveyConfig,
            response,
            answersByQuestionId: new Map(),
        };
    }

    return {
        activeSurveyConfig,
        response,
        answersByQuestionId: await loadSurveyAnswers({
            db,
            surveyResponseId: response.id,
        }),
    };
}

type WalkthroughRead = SurveyConversationLookup & {
    db: PostgresJsDatabase;
    participantId: string | undefined;
};

export async function loadWalkthrough({
    db,
    participantId,
    ...lookup
}: WalkthroughRead) {
    const definitions = await loadSurveyDefinitions({ db, ...lookup });
    const config = definitions.activity;
    const activity = await loadSurveyParticipantState({
        db,
        conversationId: definitions.conversationId,
        participantId,
        activeSurveyConfig:
            config?.deletedAt === null
                ? await loadActivitySurveyQuestions({
                      db,
                      surveyConfig: config,
                  })
                : undefined,
    });
    const project = await loadParticipantProjectSurvey({
        db,
        latest: definitions.project,
        participantId,
    });
    const formVersion = {
        surveyConfigId: config?.id ?? 0,
        currentRevision:
            definitions.revisionOffset +
            (project?.revision ?? 0) +
            (config?.currentRevision ?? 0) +
            (config?.deletedAt ? 1 : 0),
    };
    const recoveryFor = (state: SurveyParticipantState) =>
        participantSurveyRecovery({
            project,
            formVersion,
            activityQuestions:
                state.activeSurveyConfig?.questions.map((question) =>
                    deriveSurveyQuestionFormItem({
                        question,
                        storedAnswer: state.answersByQuestionId.get(
                            question.id,
                        ),
                    }),
                ) ?? [],
        });
    return { activity, project, formVersion, recoveryFor };
}

export async function getSurveyParticipationStatus({
    db,
    ...input
}: WalkthroughRead) {
    const primary = getPrimaryDatabase(db);
    async function read(reader: PostgresJsDatabase) {
        const walkthrough = await loadWalkthrough({
            db: reader,
            ...input,
        });
        return deriveWalkthroughStatus(walkthrough);
    }
    // Admission may already be part of a write transaction. Never replace its snapshot.
    return "rollback" in primary
        ? await read(primary)
        : await primary.transaction(read, {
              isolationLevel: "repeatable read",
              accessMode: "read only",
          });
}
