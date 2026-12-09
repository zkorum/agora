import { httpErrors } from "@fastify/sensible";
import {
    loadParticipantProjectSurvey,
    participantSurveyRecovery,
    participantSurveyStatus,
    loadSurveyDefinitions,
    lockActiveSurveyParticipant,
    type SurveyConversationLookup,
    saveParticipantProjectAnswer,
    withdrawProjectAnswersInTransaction,
} from "./participantProjectSurvey.js";
import {
    getEffectiveConversationParticipationMode,
    getEffectiveConversationParticipationModeWithProjectLookup,
} from "./conversationParticipationMode.js";
import type { ParticipationMode } from "@/shared/participationMode.js";
import {
    and,
    asc,
    eq,
    inArray,
    isNotNull,
    isNull,
    notInArray,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import { generateRandomSlugId } from "@/crypto.js";
import {
    conversationContentTable,
    conversationTable,
    conversationViewSnapshotTable,
    comparisonAnswerTable,
    comparisonResponseTable,
    opinionModerationTable,
    opinionGroupLineageTable,
    opinionGroupTable,
    opinionTable,
    polisAnalysisCloseGenerationTable,
    polisAnalysisCloseTable,
    projectTable,
    rankingConversationConfigTable,
    surveyAggregateOptionTable,
    surveyAggregateQuestionTable,
    surveyAggregateResultTable,
    surveyAggregateSnapshotTable,
    surveyChoiceCaptureSourceTable,
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    surveyResponseTable,
    voteTable,
} from "@/shared-backend/schema.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { refreshClosedQvLiveInputs } from "./qvLifecycle.js";
import { buildQvOwnerResponseQuery } from "./qvQueries.js";
import {
    enqueueConversationForMathWork,
    hasActiveVotesForMathWork,
    hasSurveyResponsesForMathWork,
} from "@/shared-backend/analysisScheduler.js";
import {
    shouldRecomputeAnalysisForSurveyConfigChange,
    shouldRecomputeAnalysisForSurveyTransition,
    type SurveyGateStatus as InternalSurveyGateStatus,
} from "@/shared-backend/surveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
import {
    groupSurveyAnswerOptionRows,
    loadSurveyAnswerOptionRows,
} from "./surveyAnswerOptions.js";
import {
    zodSurveyQuestionConstraints,
    type AnalysisView,
    type ConversationType,
    type RankingMode,
    type SurveyAnswerDraft,
    type SurveyAggregateRow,
    type SurveyAnswerSubmission,
    type SurveyCompletionCounts,
    type SurveyConfig,
    type SurveyChoiceDisplay,
    type SurveyGateSummary,
    type SurveyQuestionConfig,
    type SurveyQuestionConstraints,
    type SurveyQuestionFormItem,
    type SurveyQuestionType,
    type SurveyResultsAccessLevel,
} from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    ConversationParticipationStatus,
    ConversationEmailUpdateOnboardingAction,
    SurveyAnswerSaveResponse,
    SurveyAnswerRecovery,
    SurveyStatusCheckResponse,
    SurveyResponseWithdrawRequest,
    SurveyResponseWithdrawResponse,
    SurveyResultsAggregatedResponse,
} from "@/shared/types/dto.js";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import {
    buildSurveyAggregateResultRows,
    buildSurveyCompletionCounts,
    loadSurveyResultsContext,
} from "./surveyResults.js";
import {
    checkConversationParticipation,
    getParticipationBlockedReasonFromSurveyGateStatus,
} from "./participationGate.js";
import { queueConversationSurveyUpdatedEvent } from "./realtimeEventOutbox.js";
import {
    getDescriptionTextsByGroupId,
    getOpinionGroupAnalysisSelection,
    type OpinionGroupAnalysisSelection,
} from "./opinionGroupAnalysis.js";
import {
    getPremiumEntitlementSubjectForConversation,
    requirePremiumAccess,
} from "./premiumEntitlement.js";
import {
    buildContentBlockLanguageDetectionCorpus,
    buildSurveyLanguageDetectionCorpus,
    contentLanguageMetadataUpdateValues,
    type ContentLanguageMetadata,
    resolveContentLanguageMetadata,
    UNKNOWN_CONTENT_LANGUAGE_METADATA,
} from "./contentLanguageMetadata.js";
import {
    buildConversationLanguageDetectionCorpus,
    buildGoogleConversationLanguageDetectionCorpus,
} from "./conversationLanguage.js";
import { getConversationMultilingualSetting } from "./conversationMultilingual.js";
import type { SurveyQuestionContentSource } from "./contentTranslation.js";
interface ConversationAccessContext {
    conversationId: number;
    slugId: string;
    projectId: number;
    participationMode: (typeof conversationTable.$inferSelect)["participationMode"];
    conversationType: (typeof conversationTable.$inferSelect)["conversationType"];
    rankingMode: RankingMode | null;
    prioritizationType: "comparisons" | "qv" | null;
    currentContentId: number | null;
    isClosed: boolean;
}

interface SurveyConfigUpdateEffect {
    previousRequiresSurvey: boolean;
    nextRequiresSurvey: boolean;
    didQuestionEligibilityChange: boolean;
    currentQuestionSources: SurveyQuestionContentSource[];
}

async function resolveSurveyBlockLanguageMetadata({
    db,
    conversationId,
    surveyConfig,
    googleCloudCredentials,
    useGoogleLanguageDetection,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    surveyConfig: SurveyConfig;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    useGoogleLanguageDetection: boolean;
}): Promise<ContentLanguageMetadata> {
    const conversationContentRows = await db
        .select({
            title: conversationContentTable.title,
            bodyPlainText: conversationContentTable.bodyPlainText,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(eq(conversationTable.id, conversationId))
        .limit(1);
    const conversationContent = conversationContentRows.at(0);
    if (conversationContent === undefined) {
        return UNKNOWN_CONTENT_LANGUAGE_METADATA;
    }
    const bodyPlainText = conversationContent.bodyPlainText ?? "";
    const surveyCorpus = buildSurveyLanguageDetectionCorpus({ surveyConfig });

    return await resolveContentLanguageMetadata({
        text: buildContentBlockLanguageDetectionCorpus({
            conversationCorpus: buildConversationLanguageDetectionCorpus({
                conversationTitle: conversationContent.title,
                bodyPlainText,
            }),
            surveyConfig,
        }),
        googleText: buildGoogleConversationLanguageDetectionCorpus({
            conversationTitle: conversationContent.title,
            bodyPlainText,
            supplementalPlainText: surveyCorpus,
        }),
        googleCloudCredentials,
        useGoogleLanguageDetection,
    });
}

interface InternalSurveyGateSummary {
    hasSurvey: boolean;
    canParticipate: boolean;
    status: InternalSurveyGateStatus;
}

interface SurveyAnalysisRefreshContextBase {
    conversationId: number;
    slugId: string;
}

export type SurveyAnalysisRefreshContext = SurveyAnalysisRefreshContextBase &
    (
        | { conversationType: "polis" }
        | { conversationType: "gathering" }
        | {
              conversationType: "prioritizing";
              prioritizationType: "comparisons" | "qv";
          }
    );

export function buildSurveyAnalysisRefreshContext({
    conversationId,
    slugId,
    conversationType,
    rankingMode,
    prioritizationType,
}: SurveyAnalysisRefreshContextBase & {
    conversationType: ConversationType;
    rankingMode: RankingMode | null;
    prioritizationType: "comparisons" | "qv" | null;
}): SurveyAnalysisRefreshContext {
    if (conversationType === "polis" || conversationType === "gathering") {
        return { conversationId, slugId, conversationType };
    }
    if (prioritizationType === "qv")
        return { conversationId, slugId, conversationType, prioritizationType };
    if (rankingMode === null || prioritizationType !== "comparisons") {
        throw httpErrors.internalServerError(
            "Ranking conversation is missing its ranking mode",
        );
    }
    return { conversationId, slugId, conversationType, prioritizationType };
}

async function markRankingConversationDirty({
    conversationId,
    conversationSlugId,
    valkey,
}: {
    conversationId: number;
    conversationSlugId: string;
    valkey: Valkey | undefined;
}): Promise<void> {
    if (valkey === undefined) {
        return;
    }

    const member = `${String(conversationId)}:${conversationSlugId}`;
    try {
        await valkey.zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, {
            [member]: 0,
        });
    } catch (error: unknown) {
        logApiError({
            logger: log,
            level: "error",
            event: {
                event: "survey_scoring_queue_failed",
                conversationId,
                conversationSlugId,
            },
            error,
        });
    }
}

async function lockConversationForSurveyEdit({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}): Promise<void> {
    await db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(eq(conversationTable.id, conversationId))
        .for("update", { of: conversationTable });
}

async function lockSurveyParticipantWrite({
    db,
    conversationId,
    participantId,
    expectedParticipationMode,
    allowClosed,
}: {
    db: PostgresTransaction;
    conversationId: number;
    participantId: string;
    expectedParticipationMode: ParticipationMode;
    allowClosed: boolean;
}): Promise<void> {
    await lockActiveSurveyParticipant({ db, userId: participantId });
    // KEY SHARE excludes survey editors' UPDATE lock, but is compatible with
    // other participants and the analysis scheduler's NO KEY UPDATE lock.
    const conversations = await db
        .select({
            mode: getEffectiveConversationParticipationMode(
                projectTable.participationMode,
            ),
            isClosed: conversationTable.isClosed,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                eq(conversationTable.id, conversationId),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
                isNull(projectTable.deletedAt),
            ),
        )
        .for("key share");
    const conversation = conversations.at(0);
    if (!conversation) throw httpErrors.notFound("Conversation not found");
    if (
        conversation.mode !== expectedParticipationMode ||
        (!allowClosed && conversation.isClosed)
    )
        throw httpErrors.conflict("Conversation participation changed");
}

export async function scheduleConversationAnalysisForSurveyChange({
    db,
    conversation,
}: {
    db: PostgresTransaction;
    conversation: SurveyAnalysisRefreshContext;
}): Promise<boolean> {
    if (conversation.conversationType === "gathering") return false;
    if (conversation.conversationType === "prioritizing") {
        if (conversation.prioritizationType === "qv") {
            await scheduleQvStatsRefresh({
                db,
                conversationIds: [conversation.conversationId],
            });
            await refreshClosedQvLiveInputs({
                db,
                conversationIds: [conversation.conversationId],
            });
            return true;
        }
        return true;
    }

    const hasActiveVotes = await hasActiveVotesForMathWork({
        db,
        conversationId: conversation.conversationId,
    });
    const hasSurveyResponses = await hasSurveyResponsesForMathWork({
        db,
        conversationId: conversation.conversationId,
    });
    if (!hasActiveVotes && !hasSurveyResponses) {
        return false;
    }

    await scheduleConversationAnalysisRefresh({
        db,
        conversationId: conversation.conversationId,
        log,
        queueStrategy: "caller_will_enqueue",
    });
    return true;
}

export async function wakeScheduledConversationAnalysisForSurveyChange({
    conversation,
    valkey,
}: {
    conversation: SurveyAnalysisRefreshContext;
    valkey: Valkey | undefined;
}): Promise<void> {
    if (conversation.conversationType === "gathering") return;
    if (conversation.conversationType === "prioritizing") {
        if (conversation.prioritizationType === "qv") return;
        await markRankingConversationDirty({
            conversationId: conversation.conversationId,
            conversationSlugId: conversation.slugId,
            valkey,
        });
        return;
    }

    enqueueConversationForMathWork({
        valkey,
        schedule: {
            conversationId: conversation.conversationId,
            conversationSlugId: conversation.slugId,
        },
        log,
    });
}

async function hasParticipantAnalysisInput({
    db,
    conversation,
    participantId,
}: {
    db: PostgresJsDatabase;
    conversation: SurveyAnalysisRefreshContext;
    participantId: string;
}): Promise<boolean> {
    if (conversation.conversationType === "gathering") return false;
    if (conversation.conversationType === "prioritizing") {
        if (conversation.prioritizationType === "qv") {
            const responses = await buildQvOwnerResponseQuery({
                db,
                conversationId: conversation.conversationId,
                userId: participantId,
            });
            return responses.some((response) => response.versionId !== null);
        }
        const rows = await db
            .select({ id: comparisonResponseTable.id })
            .from(comparisonResponseTable)
            .innerJoin(
                comparisonAnswerTable,
                eq(
                    comparisonAnswerTable.comparisonResponseId,
                    comparisonResponseTable.id,
                ),
            )
            .where(
                and(
                    eq(
                        comparisonResponseTable.conversationId,
                        conversation.conversationId,
                    ),
                    eq(comparisonResponseTable.participantId, participantId),
                    isNull(comparisonAnswerTable.deletedAt),
                ),
            )
            .limit(1);
        return rows.length > 0;
    }

    const rows = await db
        .select({ id: voteTable.id })
        .from(voteTable)
        .innerJoin(opinionTable, eq(voteTable.opinionId, opinionTable.id))
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversation.conversationId),
                eq(voteTable.authorId, participantId),
                isNotNull(voteTable.currentContentId),
                isNotNull(opinionTable.currentContentId),
                isNull(opinionModerationTable.id),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

async function scheduleConversationAnalysisForParticipantSurveyTransition({
    db,
    conversation,
    participantId,
}: {
    db: PostgresTransaction;
    conversation: SurveyAnalysisRefreshContext;
    participantId: string;
}): Promise<boolean> {
    const hasAnalysisInput = await hasParticipantAnalysisInput({
        db,
        conversation,
        participantId,
    });

    if (!hasAnalysisInput) {
        return false;
    }

    return await scheduleConversationAnalysisForSurveyChange({
        db,
        conversation,
    });
}

export interface ActiveSurveyOptionRecord {
    id: number;
    slugId: string;
    currentContentId?: number | null;
    displayOrder: number;
    optionText: string;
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
    const optionsByAnswerId = groupSurveyAnswerOptionRows(
        await loadSurveyAnswerOptionRows({
            db,
            answerIds: answerRows.map((answer) => answer.answerId),
        }),
    );
    return new Map(
        answerRows.map((answer) => [
            answer.surveyQuestionId,
            {
                answerId: answer.answerId,
                answeredQuestionSemanticVersion:
                    answer.answeredQuestionSemanticVersion,
                optionSlugIds: optionsByAnswerId.get(answer.answerId) ?? [],
            },
        ]),
    );
}

function normalizeSurveyConfigInput({
    surveyConfig,
}: {
    surveyConfig: SurveyConfig | null;
}): SurveyConfig | null {
    if (surveyConfig === null || surveyConfig.questions.length === 0) {
        return null;
    }
    return surveyConfig;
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

async function getConversationAccessContextBySlugId({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<ConversationAccessContext> {
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            slugId: conversationTable.slugId,
            projectId: conversationTable.projectId,
            participationMode:
                getEffectiveConversationParticipationModeWithProjectLookup(db),
            conversationType: conversationTable.conversationType,
            rankingMode: rankingConversationConfigTable.rankingMode,
            prioritizationType: conversationTable.prioritizationType,
            currentContentId: conversationTable.currentContentId,
            isClosed: conversationTable.isClosed,
        })
        .from(conversationTable)
        .leftJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        )
        .limit(1);

    const conversation = rows.at(0);
    if (conversation === undefined) {
        throw httpErrors.notFound("Conversation not found");
    }

    return conversation;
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

async function softDeleteSurveyResponseAnswers({
    db,
    surveyResponseId,
    now,
}: {
    db: PostgresJsDatabase;
    surveyResponseId: number;
    now: Date;
}): Promise<void> {
    const answerRows = await db
        .update(surveyAnswerTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(surveyAnswerTable.surveyResponseId, surveyResponseId),
                isNull(surveyAnswerTable.deletedAt),
            ),
        )
        .returning({ id: surveyAnswerTable.id });

    const answerIds = answerRows.map((answer) => answer.id);
    if (answerIds.length === 0) {
        return;
    }

    await db
        .update(surveyAnswerOptionTable)
        .set({ deletedAt: now })
        .where(
            and(
                inArray(surveyAnswerOptionTable.surveyAnswerId, answerIds),
                isNull(surveyAnswerOptionTable.deletedAt),
            ),
        );
}

async function insertSurveyQuestion({
    db,
    conversationSlugId,
    surveyConfigId,
    conversationId,
    question,
    now,
    sourceLanguageMetadata,
}: {
    db: PostgresJsDatabase;
    conversationSlugId?: string;
    surveyConfigId: number;
    conversationId: number;
    question: SurveyQuestionConfig;
    now: Date;
    sourceLanguageMetadata: ContentLanguageMetadata;
}): Promise<SurveyQuestionContentSource> {
    const questionSlugId = question.questionSlugId ?? generateRandomSlugId();
    const insertedQuestions = await db
        .insert(surveyQuestionTable)
        .values({
            slugId: questionSlugId,
            surveyConfigId,
            conversationId,
            questionType: question.questionType,
            choiceDisplay: question.choiceDisplay,
            currentContentId: null,
            currentSemanticVersion: 1,
            displayOrder: question.displayOrder,
            isRequired: question.isRequired,
            isPublicAggregateSuppressionEnabled:
                question.isPublicAggregateSuppressionEnabled,
            createdAt: now,
            updatedAt: now,
        })
        .returning({ id: surveyQuestionTable.id });
    const surveyQuestionId = insertedQuestions[0].id;

    const insertedContent = await db
        .insert(surveyQuestionContentTable)
        .values({
            surveyQuestionId,
            questionText: question.questionText,
            constraints: question.constraints,
            ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
            createdAt: now,
        })
        .returning({
            id: surveyQuestionContentTable.id,
            publicId: surveyQuestionContentTable.publicId,
        });

    await db
        .update(surveyQuestionTable)
        .set({ currentContentId: insertedContent[0].id })
        .where(eq(surveyQuestionTable.id, surveyQuestionId));

    const options = question.options;
    const optionSources: SurveyQuestionContentSource["options"] = [];
    for (const option of options) {
        const optionSlugId = option.optionSlugId ?? generateRandomSlugId();
        const insertedOptions = await db
            .insert(surveyQuestionOptionTable)
            .values({
                slugId: optionSlugId,
                surveyQuestionId,
                currentContentId: null,
                displayOrder: option.displayOrder,
                createdAt: now,
                updatedAt: now,
            })
            .returning({ id: surveyQuestionOptionTable.id });

        const surveyQuestionOptionId = insertedOptions[0].id;
        const insertedOptionContent = await db
            .insert(surveyQuestionOptionContentTable)
            .values({
                surveyQuestionOptionId,
                optionText: option.optionText,
                ...contentLanguageMetadataUpdateValues(sourceLanguageMetadata),
                createdAt: now,
            })
            .returning({
                id: surveyQuestionOptionContentTable.id,
                publicId: surveyQuestionOptionContentTable.publicId,
            });

        await db
            .update(surveyQuestionOptionTable)
            .set({ currentContentId: insertedOptionContent[0].id })
            .where(eq(surveyQuestionOptionTable.id, surveyQuestionOptionId));

        optionSources.push({
            optionSlugId,
            contentId: insertedOptionContent[0].id,
            publicId: insertedOptionContent[0].publicId,
            optionText: option.optionText,
            sourceLanguageCode: sourceLanguageMetadata.sourceLanguageCode,
            sourceRawLanguageCode: sourceLanguageMetadata.sourceRawLanguageCode,
            sourceLanguageProvider:
                sourceLanguageMetadata.sourceLanguageProvider,
            sourceLanguageConfidence:
                sourceLanguageMetadata.sourceLanguageConfidence,
        });
    }

    return {
        conversationId,
        conversationSlugId: conversationSlugId ?? "",
        questionSlugId,
        questionId: surveyQuestionId,
        contentId: insertedContent[0].id,
        publicId: insertedContent[0].publicId,
        questionText: question.questionText,
        sourceLanguageCode: sourceLanguageMetadata.sourceLanguageCode,
        sourceRawLanguageCode: sourceLanguageMetadata.sourceRawLanguageCode,
        sourceLanguageProvider: sourceLanguageMetadata.sourceLanguageProvider,
        sourceLanguageConfidence:
            sourceLanguageMetadata.sourceLanguageConfidence,
        options: optionSources,
    };
}

async function replaceActivitySurvey({
    db,
    conversationId,
    existingSurveyConfig,
    surveyConfig,
    now,
    sourceLanguageMetadata,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    existingSurveyConfig: ActiveSurveyConfigRecord;
    surveyConfig: SurveyConfig;
    now: Date;
    sourceLanguageMetadata: ContentLanguageMetadata;
}): Promise<{ didQuestionEligibilityChange: boolean }> {
    const existingQuestionsBySlugId = new Map(
        existingSurveyConfig.questions.map((question) => [
            question.slugId,
            question,
        ]),
    );
    let didQuestionEligibilityChange = false;

    // Map each nonnegative smallint position to its own negative position
    // while reordering. Global question and option IDs can exceed smallint.
    await db
        .update(surveyQuestionTable)
        .set({ displayOrder: sql`-1 - ${surveyQuestionTable.displayOrder}` })
        .where(
            and(
                eq(surveyQuestionTable.surveyConfigId, existingSurveyConfig.id),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        );
    const nextQuestionSlugIds = new Set(
        surveyConfig.questions.map((question) => question.questionSlugId),
    );
    const retainedQuestionIds = existingSurveyConfig.questions
        .filter((question) => nextQuestionSlugIds.has(question.slugId))
        .map((question) => question.id);
    if (retainedQuestionIds.length > 0)
        await db
            .update(surveyQuestionOptionTable)
            .set({
                displayOrder: sql`-1 - ${surveyQuestionOptionTable.displayOrder}`,
            })
            .where(
                and(
                    inArray(
                        surveyQuestionOptionTable.surveyQuestionId,
                        retainedQuestionIds,
                    ),
                    isNotNull(surveyQuestionOptionTable.currentContentId),
                ),
            );

    for (const question of surveyConfig.questions) {
        const existingQuestion =
            question.questionSlugId === undefined
                ? undefined
                : existingQuestionsBySlugId.get(question.questionSlugId);
        if (existingQuestion === undefined) {
            didQuestionEligibilityChange = true;
            await insertSurveyQuestion({
                db,
                surveyConfigId: existingSurveyConfig.id,
                conversationId,
                question,
                now,
                sourceLanguageMetadata,
            });
            continue;
        }

        if (
            existingQuestion.isPublicAggregateSuppressionEnabled &&
            !question.isPublicAggregateSuppressionEnabled
        ) {
            throw httpErrors.badRequest(
                "Public aggregate suppression cannot be disabled after it was enabled",
            );
        }

        const constraintsChanged =
            existingQuestion.constraints.minSelections !==
                question.constraints.minSelections ||
            existingQuestion.constraints.maxSelections !==
                question.constraints.maxSelections;
        const questionTextChanged =
            existingQuestion.questionText !== question.questionText;
        const nextOptions = question.options;
        let semanticChanged =
            constraintsChanged ||
            (questionTextChanged && question.textChangeIsSemantic === true);

        if (questionTextChanged || constraintsChanged) {
            const insertedContent = await db
                .insert(surveyQuestionContentTable)
                .values({
                    surveyQuestionId: existingQuestion.id,
                    questionText: question.questionText,
                    constraints: question.constraints,
                    ...contentLanguageMetadataUpdateValues(
                        sourceLanguageMetadata,
                    ),
                    createdAt: now,
                })
                .returning({ id: surveyQuestionContentTable.id });

            await db
                .update(surveyQuestionTable)
                .set({ currentContentId: insertedContent[0].id })
                .where(eq(surveyQuestionTable.id, existingQuestion.id));
        }

        const existingOptionsBySlugId = new Map(
            existingQuestion.options.map((option) => [option.slugId, option]),
        );
        const nextOptionSlugIds = new Set(
            nextOptions
                .map((option) => option.optionSlugId)
                .filter(
                    (optionSlugId): optionSlugId is string =>
                        optionSlugId !== undefined,
                ),
        );

        for (const existingOption of existingQuestion.options) {
            if (!nextOptionSlugIds.has(existingOption.slugId)) {
                semanticChanged = true;
                await db
                    .update(surveyQuestionOptionTable)
                    .set({
                        currentContentId: null,
                        displayOrder: existingOption.displayOrder,
                        updatedAt: now,
                    })
                    .where(eq(surveyQuestionOptionTable.id, existingOption.id));
            }
        }

        for (const option of nextOptions) {
            const existingOption =
                option.optionSlugId === undefined
                    ? undefined
                    : existingOptionsBySlugId.get(option.optionSlugId);
            if (existingOption === undefined) {
                semanticChanged = true;
                const insertedOption = await db
                    .insert(surveyQuestionOptionTable)
                    .values({
                        slugId: option.optionSlugId ?? generateRandomSlugId(),
                        surveyQuestionId: existingQuestion.id,
                        currentContentId: null,
                        displayOrder: option.displayOrder,
                        createdAt: now,
                        updatedAt: now,
                    })
                    .returning({ id: surveyQuestionOptionTable.id });
                const insertedOptionContent = await db
                    .insert(surveyQuestionOptionContentTable)
                    .values({
                        surveyQuestionOptionId: insertedOption[0].id,
                        optionText: option.optionText,
                        ...contentLanguageMetadataUpdateValues(
                            sourceLanguageMetadata,
                        ),
                        createdAt: now,
                    })
                    .returning({ id: surveyQuestionOptionContentTable.id });
                await db
                    .update(surveyQuestionOptionTable)
                    .set({ currentContentId: insertedOptionContent[0].id })
                    .where(
                        eq(surveyQuestionOptionTable.id, insertedOption[0].id),
                    );
                continue;
            }

            if (existingOption.optionText !== option.optionText) {
                if (option.textChangeIsSemantic === true) {
                    semanticChanged = true;
                }
                const insertedOptionContent = await db
                    .insert(surveyQuestionOptionContentTable)
                    .values({
                        surveyQuestionOptionId: existingOption.id,
                        optionText: option.optionText,
                        ...contentLanguageMetadataUpdateValues(
                            sourceLanguageMetadata,
                        ),
                        createdAt: now,
                    })
                    .returning({ id: surveyQuestionOptionContentTable.id });
                await db
                    .update(surveyQuestionOptionTable)
                    .set({
                        currentContentId: insertedOptionContent[0].id,
                        displayOrder: option.displayOrder,
                        updatedAt: now,
                    })
                    .where(eq(surveyQuestionOptionTable.id, existingOption.id));
            } else if (existingOption.displayOrder !== option.displayOrder) {
                await db
                    .update(surveyQuestionOptionTable)
                    .set({
                        displayOrder: option.displayOrder,
                        updatedAt: now,
                    })
                    .where(eq(surveyQuestionOptionTable.id, existingOption.id));
            } else {
                await db
                    .update(surveyQuestionOptionTable)
                    .set({ displayOrder: option.displayOrder })
                    .where(eq(surveyQuestionOptionTable.id, existingOption.id));
            }
        }

        if (
            semanticChanged ||
            existingQuestion.isRequired !== question.isRequired
        ) {
            didQuestionEligibilityChange = true;
        }
        await db
            .update(surveyQuestionTable)
            .set({
                questionType: question.questionType,
                choiceDisplay: question.choiceDisplay,
                currentSemanticVersion: semanticChanged
                    ? existingQuestion.currentSemanticVersion + 1
                    : existingQuestion.currentSemanticVersion,
                displayOrder: question.displayOrder,
                isRequired: question.isRequired,
                isPublicAggregateSuppressionEnabled:
                    question.isPublicAggregateSuppressionEnabled,
                updatedAt: now,
            })
            .where(eq(surveyQuestionTable.id, existingQuestion.id));
    }

    for (const existingQuestion of existingSurveyConfig.questions) {
        if (!nextQuestionSlugIds.has(existingQuestion.slugId)) {
            didQuestionEligibilityChange = true;
            await db
                .update(surveyQuestionTable)
                .set({
                    currentContentId: null,
                    displayOrder: existingQuestion.displayOrder,
                    updatedAt: now,
                })
                .where(eq(surveyQuestionTable.id, existingQuestion.id));
        }
    }

    await db
        .update(surveyConfigTable)
        .set({
            currentRevision: existingSurveyConfig.currentRevision + 1,
            updatedAt: now,
        })
        .where(eq(surveyConfigTable.id, existingSurveyConfig.id));

    return { didQuestionEligibilityChange };
}

export async function setSurveyConfigForConversation({
    db,
    conversationSlugId,
    conversationId,
    surveyConfig,
    now,
    googleCloudCredentials,
    useGoogleLanguageDetection = false,
    sourceLanguageMetadata,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    conversationId: number;
    surveyConfig: SurveyConfig | null;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    useGoogleLanguageDetection?: boolean;
    sourceLanguageMetadata?: ContentLanguageMetadata;
}): Promise<SurveyConfigUpdateEffect> {
    const normalizedSurveyConfig = normalizeSurveyConfigInput({ surveyConfig });
    const previousSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
    });
    const previousRequiresSurvey =
        (previousSurveyConfig?.questions.length ?? 0) > 0;
    const nextRequiresSurvey = normalizedSurveyConfig !== null;
    if (normalizedSurveyConfig === null) {
        if (previousSurveyConfig !== undefined) {
            await db
                .update(surveyConfigTable)
                .set({ deletedAt: now, updatedAt: now })
                .where(eq(surveyConfigTable.id, previousSurveyConfig.id));
        }
        return {
            previousRequiresSurvey,
            nextRequiresSurvey,
            didQuestionEligibilityChange: previousRequiresSurvey,
            currentQuestionSources: [],
        };
    }

    const surveySourceLanguageMetadata =
        sourceLanguageMetadata ??
        (await resolveSurveyBlockLanguageMetadata({
            db,
            conversationId,
            surveyConfig: normalizedSurveyConfig,
            googleCloudCredentials,
            useGoogleLanguageDetection,
        }));

    if (previousSurveyConfig === undefined) {
        const insertedSurveyConfig = await db
            .insert(surveyConfigTable)
            .values({
                conversationId,
                currentRevision: 1,

                createdAt: now,
                updatedAt: now,
                deletedAt: null,
            })
            .returning({ id: surveyConfigTable.id });

        const currentQuestionSources: SurveyQuestionContentSource[] = [];
        for (const question of normalizedSurveyConfig.questions) {
            currentQuestionSources.push(
                await insertSurveyQuestion({
                    db,
                    conversationSlugId,
                    surveyConfigId: insertedSurveyConfig[0].id,
                    conversationId,
                    question,
                    now,
                    sourceLanguageMetadata: surveySourceLanguageMetadata,
                }),
            );
        }
        return {
            previousRequiresSurvey,
            nextRequiresSurvey,
            didQuestionEligibilityChange: nextRequiresSurvey,
            currentQuestionSources,
        };
    }

    const { didQuestionEligibilityChange } = await replaceActivitySurvey({
        db,
        existingSurveyConfig: previousSurveyConfig,
        conversationId,
        surveyConfig: normalizedSurveyConfig,
        now,
        sourceLanguageMetadata: surveySourceLanguageMetadata,
    });

    return {
        previousRequiresSurvey,
        nextRequiresSurvey,
        didQuestionEligibilityChange,
        currentQuestionSources: [],
    };
}

export async function getSurveyConfigForConversation({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}): Promise<SurveyConfig | undefined> {
    const activeSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
    });
    if (activeSurveyConfig === undefined) {
        return undefined;
    }

    return {
        questions: activeSurveyConfig.questions.map((question) =>
            surveyQuestionToConfig({ question }),
        ),
    };
}

export async function fetchSurveyConfig({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<SurveyConfig | undefined> {
    const { conversationId } = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });
    return await getSurveyConfigForConversation({ db, conversationId });
}

type WalkthroughRead = SurveyConversationLookup & {
    db: PostgresJsDatabase;
    participantId: string | undefined;
};
async function loadWalkthrough({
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

function walkthroughStatus(
    recovery: SurveyAnswerRecovery,
): SurveyStatusCheckResponse {
    return {
        routeResolution: recovery.routeResolution,
        surveyGate:
            recovery.kind === "survey"
                ? recovery.form.surveyGate
                : recovery.surveyGate,
    };
}

function savedFormQuestion({
    recovery,
    questionSlugId,
}: {
    recovery: Extract<SurveyAnswerRecovery, { kind: "survey" }>;
    questionSlugId: string;
}) {
    const saved = recovery.form.questions.find(
        (question) => question.questionSlugId === questionSlugId,
    );
    if (!saved) throw new Error("Missing saved survey question");
    return saved;
}

export async function fetchSurveyForm({
    db,
    conversationSlugId,
    participantId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    participantId: string | undefined;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const walkthrough = await loadWalkthrough({
                db: tx,
                conversationSlugId,
                participantId,
            });
            const recovery = walkthrough.recoveryFor(walkthrough.activity);
            if (recovery.kind !== "survey")
                throw httpErrors.notFound("Survey not found");
            return {
                ...recovery.form,
                projectSourceVersion: walkthrough.project?.sourceVersion,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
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

interface SurveyAggregateRowsFromSnapshot {
    suppressedRows: SurveyAggregateRow[];
    fullRows: SurveyAggregateRow[];
    hasPublicAggregateSuppressionEnabled: boolean;
}

async function fetchSurveyAggregateRowsFromSnapshot({
    db,
    conversationId,
    surveyAggregateSnapshotId,
    overallSurveyAggregateSnapshotId,
    selectedCandidateId,
    displayLanguage,
    useSystemDescriptions,
    currentPublicSuppressionByQuestionId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    surveyAggregateSnapshotId: number;
    overallSurveyAggregateSnapshotId: number;
    selectedCandidateId: number | undefined;
    displayLanguage: SupportedDisplayLanguageCodes;
    useSystemDescriptions: boolean;
    currentPublicSuppressionByQuestionId: Map<string, boolean> | undefined;
}): Promise<SurveyAggregateRowsFromSnapshot> {
    const aggregateRows = await db
        .select({
            scope: surveyAggregateResultTable.scope,
            groupId: surveyAggregateResultTable.groupId,
            groupKey: opinionGroupTable.key,
            systemDescriptionId: opinionGroupLineageTable.systemDescriptionId,
            adminDescriptionId: opinionGroupLineageTable.adminDescriptionId,
            questionId: sql<string>`coalesce(${surveyAggregateQuestionTable.questionSlugId}, ${surveyAggregateQuestionTable.projectQuestionId}::text)`,
            questionType: surveyAggregateQuestionTable.questionType,
            projectQuestionId: surveyAggregateQuestionTable.projectQuestionId,
            question: surveyAggregateQuestionTable.questionText,
            questionOrder: surveyAggregateQuestionTable.questionOrder,
            isPublicAggregateSuppressionEnabled:
                surveyAggregateQuestionTable.isPublicAggregateSuppressionEnabled,
            optionId: sql<string>`coalesce(${surveyAggregateOptionTable.optionSlugId}, ${surveyAggregateOptionTable.projectOptionId}::text)`,
            option: surveyAggregateOptionTable.optionText,
            optionOrder: surveyAggregateOptionTable.optionOrder,
            suppressedCount: surveyAggregateResultTable.suppressedCount,
            suppressedPercentage:
                surveyAggregateResultTable.suppressedPercentage,
            fullCount: surveyAggregateResultTable.fullCount,
            fullPercentage: surveyAggregateResultTable.fullPercentage,
            isSuppressed: surveyAggregateResultTable.isSuppressed,
            suppressionReason: surveyAggregateResultTable.suppressionReason,
        })
        .from(surveyAggregateResultTable)
        .innerJoin(
            surveyAggregateQuestionTable,
            eq(
                surveyAggregateQuestionTable.id,
                surveyAggregateResultTable.surveyAggregateQuestionId,
            ),
        )
        .innerJoin(
            surveyAggregateOptionTable,
            eq(
                surveyAggregateOptionTable.id,
                surveyAggregateResultTable.surveyAggregateOptionId,
            ),
        )
        .innerJoin(conversationTable, eq(conversationTable.id, conversationId))
        .innerJoin(
            projectTable,
            and(
                eq(projectTable.id, conversationTable.projectId),
                isNull(projectTable.deletedAt),
            ),
        )
        .leftJoin(
            surveyChoiceCaptureSourceTable,
            eq(
                surveyChoiceCaptureSourceTable.id,
                surveyAggregateQuestionTable.sourceId,
            ),
        )
        .leftJoin(
            opinionGroupTable,
            eq(opinionGroupTable.id, surveyAggregateResultTable.groupId),
        )
        .leftJoin(
            opinionGroupLineageTable,
            eq(opinionGroupLineageTable.id, opinionGroupTable.lineageId),
        )
        .where(
            and(
                isNull(conversationTable.deletedAt),
                or(
                    isNull(surveyAggregateQuestionTable.projectQuestionId),
                    eq(
                        surveyChoiceCaptureSourceTable.projectId,
                        projectTable.id,
                    ),
                ),
                or(
                    and(
                        eq(
                            surveyAggregateResultTable.surveyAggregateSnapshotId,
                            overallSurveyAggregateSnapshotId,
                        ),
                        eq(surveyAggregateResultTable.scope, "overall"),
                    ),
                    selectedCandidateId === undefined
                        ? undefined
                        : and(
                              eq(
                                  surveyAggregateResultTable.surveyAggregateSnapshotId,
                                  surveyAggregateSnapshotId,
                              ),
                              eq(
                                  surveyAggregateResultTable.scope,
                                  "opinion_group",
                              ),
                              eq(
                                  surveyAggregateResultTable.candidateId,
                                  selectedCandidateId,
                              ),
                          ),
                ),
            ),
        )
        .orderBy(
            asc(surveyAggregateQuestionTable.questionOrder),
            asc(surveyAggregateQuestionTable.questionSlugId),
            asc(surveyAggregateResultTable.scope),
            asc(opinionGroupTable.key),
            asc(surveyAggregateOptionTable.optionOrder),
            asc(surveyAggregateOptionTable.optionSlugId),
        );

    const groupsById = new Map<
        number,
        {
            groupId: number;
            systemDescriptionId: number | null;
            adminDescriptionId: number | null;
        }
    >();
    for (const row of aggregateRows) {
        if (row.scope !== "opinion_group") {
            continue;
        }
        if (row.groupId === null || row.groupKey === null) {
            throw httpErrors.internalServerError(
                "Survey aggregate group row is missing opinion group metadata",
            );
        }
        groupsById.set(row.groupId, {
            groupId: row.groupId,
            systemDescriptionId: row.systemDescriptionId,
            adminDescriptionId: row.adminDescriptionId,
        });
    }

    const descriptionsByGroupId = await getDescriptionTextsByGroupId({
        db,
        groups: Array.from(groupsById.values()),
        displayLanguage,
        includeSystemDescriptions: useSystemDescriptions,
    });

    const suppressedRows: SurveyAggregateRow[] = [];
    const fullRows: SurveyAggregateRow[] = [];
    let hasPublicAggregateSuppressionEnabled = false;

    for (const row of aggregateRows) {
        const isPublicAggregateSuppressionEnabled =
            currentPublicSuppressionByQuestionId?.get(row.questionId) ??
            (row.projectQuestionId !== null ||
                row.isPublicAggregateSuppressionEnabled);
        const surveyScope =
            row.projectQuestionId === null ? "activity" : "project";
        hasPublicAggregateSuppressionEnabled ||=
            isPublicAggregateSuppressionEnabled;

        const fullCount = row.fullCount;
        const fullPercentage = row.fullPercentage ?? undefined;
        let suppressedCount: number | undefined;
        let suppressedPercentage: number | undefined;
        let suppressedReason: SurveyAggregateRow["suppressionReason"];
        if (row.isSuppressed) {
            if (row.suppressionReason === null) {
                throw httpErrors.internalServerError(
                    "Suppressed survey aggregate row is missing suppression reason",
                );
            }
            suppressedReason = row.suppressionReason;
        } else {
            if (row.suppressedCount === null) {
                throw httpErrors.internalServerError(
                    "Unsuppressed survey aggregate row is missing count",
                );
            }
            suppressedCount = row.suppressedCount;
            suppressedPercentage = row.suppressedPercentage ?? undefined;
        }

        const displayedCount = isPublicAggregateSuppressionEnabled
            ? suppressedCount
            : fullCount;
        const displayedPercentage = isPublicAggregateSuppressionEnabled
            ? suppressedPercentage
            : fullPercentage;
        const displayedIsSuppressed =
            isPublicAggregateSuppressionEnabled && row.isSuppressed;
        const displayedSuppressionReason = isPublicAggregateSuppressionEnabled
            ? suppressedReason
            : undefined;

        if (row.scope === "overall") {
            suppressedRows.push({
                scope: "overall",
                surveyScope,
                clusterId: "",
                clusterLabel: "",
                questionId: row.questionId,
                questionType: row.questionType,
                question: row.question,
                optionId: row.optionId,
                option: row.option,
                count: displayedCount,
                percentage: displayedPercentage,
                isSuppressed: displayedIsSuppressed,
                isPublicAggregateSuppressionEnabled,
                suppressionReason: displayedSuppressionReason,
            });
            fullRows.push({
                scope: "overall",
                surveyScope,
                clusterId: "",
                clusterLabel: "",
                questionId: row.questionId,
                questionType: row.questionType,
                question: row.question,
                optionId: row.optionId,
                option: row.option,
                count: fullCount,
                percentage: fullPercentage,
                isSuppressed: false,
                isPublicAggregateSuppressionEnabled,
                suppressionReason: undefined,
            });
            continue;
        }

        if (row.groupId === null || row.groupKey === null) {
            throw httpErrors.internalServerError(
                "Survey aggregate group row is missing opinion group metadata",
            );
        }

        const description = descriptionsByGroupId.get(row.groupId);
        const clusterLabel = description?.label ?? `Group ${row.groupKey}`;
        suppressedRows.push({
            scope: "cluster",
            surveyScope,
            clusterId: row.groupKey,
            clusterLabel,
            questionId: row.questionId,
            questionType: row.questionType,
            question: row.question,
            optionId: row.optionId,
            option: row.option,
            count: displayedCount,
            percentage: displayedPercentage,
            isSuppressed: displayedIsSuppressed,
            isPublicAggregateSuppressionEnabled,
            suppressionReason: displayedSuppressionReason,
        });
        fullRows.push({
            scope: "cluster",
            surveyScope,
            clusterId: row.groupKey,
            clusterLabel,
            questionId: row.questionId,
            questionType: row.questionType,
            question: row.question,
            optionId: row.optionId,
            option: row.option,
            count: fullCount,
            percentage: fullPercentage,
            isSuppressed: false,
            isPublicAggregateSuppressionEnabled,
            suppressionReason: undefined,
        });
    }

    return {
        suppressedRows,
        fullRows,
        hasPublicAggregateSuppressionEnabled,
    };
}

function getCurrentPublicSuppressionByQuestionId({
    activeSurveyConfig,
}: {
    activeSurveyConfig: ActiveSurveyConfigRecord;
}): Map<string, boolean> {
    return new Map(
        activeSurveyConfig.questions.map((question) => [
            question.slugId,
            question.isPublicAggregateSuppressionEnabled,
        ]),
    );
}

async function getPolisSurveyAggregateSnapshot({
    db,
    viewSnapshotId,
    candidateId,
    surveySource,
}: {
    db: PostgresJsDatabase;
    viewSnapshotId: number;
    candidateId: number | undefined;
    surveySource: NonNullable<OpinionGroupAnalysisSelection["surveySource"]>;
}): Promise<
    | {
          id: number;
          overallId: number;
          suppressionThreshold: number;
          source: NonNullable<SurveyResultsAggregatedResponse["source"]>;
      }
    | undefined
> {
    const aggregate = surveyAggregateSnapshotTable;
    if (surveySource.kind === "frame") {
        const rows = await db
            .select({
                id: aggregate.id,
                originalAggregateId: aggregate.sourceSurveyAggregateSnapshotId,
                suppressionThreshold: aggregate.suppressionThreshold,
            })
            .from(aggregate)
            .where(eq(aggregate.id, surveySource.aggregateSnapshotId));
        const row = rows.at(0);
        return row === undefined
            ? undefined
            : {
                  id: row.id,
                  overallId: row.originalAggregateId ?? row.id,
                  suppressionThreshold: row.suppressionThreshold,
                  source: { kind: "polis_frame", viewSnapshotId, candidateId },
              };
    }

    const view = conversationViewSnapshotTable;
    const generation = polisAnalysisCloseGenerationTable;
    const close = polisAnalysisCloseTable;
    const original = alias(view, "original_survey_view");
    const rows = await db
        .select({
            id: aggregate.id,
            suppressionThreshold: aggregate.suppressionThreshold,
            originalViewSnapshotId: original.id,
        })
        .from(view)
        .innerJoin(
            generation,
            and(
                eq(generation.conversationId, view.conversationId),
                eq(generation.dataGeneration, view.closeReplacementGeneration),
                isNotNull(generation.publishedAt),
            ),
        )
        .innerJoin(
            close,
            and(
                eq(close.closeId, generation.closeId),
                eq(close.opinionGroupSpecId, view.opinionGroupSpecId),
            ),
        )
        .innerJoin(original, eq(original.id, close.originalViewSnapshotId))
        .innerJoin(
            aggregate,
            eq(aggregate.id, original.surveyAggregateSnapshotId),
        )
        .where(eq(view.id, viewSnapshotId));

    const row = rows.at(0);
    if (row === undefined) return undefined;
    return {
        id: row.id,
        overallId: row.id,
        suppressionThreshold: row.suppressionThreshold,
        source: {
            kind: "original_close",
            viewSnapshotId,
            originalViewSnapshotId: row.originalViewSnapshotId,
        },
    };
}

export async function fetchSurveyAggregatedResults({
    db: database,
    conversationSlugId,
    analysisView,
    checkpointViewSnapshotId,
    accessLevel,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    analysisView: AnalysisView | undefined;
    checkpointViewSnapshotId: number | undefined;
    accessLevel: SurveyResultsAccessLevel;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Omit<SurveyResultsAggregatedResponse, "questionDisplayContents">> {
    // The survey follows the current served frame, including switches back to
    // an older result. Exact requests still resolve the explicit checkpoint ID.
    const db = getPrimaryDatabase(database);
    const conversation = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });
    if (conversation.conversationType === "prioritizing") {
        const context = await db.transaction(
            async (tx) =>
                await loadSurveyResultsContext({
                    db: tx,
                    conversationId: conversation.conversationId,
                    conversationType: conversation.conversationType,
                }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
        if (context.activeSurveyConfig === undefined) {
            return {
                hasSurvey: false,
                accessLevel,
                suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
                suppressedRows: [],
                fullRows: undefined,
            };
        }

        const aggregateRows = buildSurveyAggregateResultRows({
            context,
            includeFullRows: accessLevel === "owner",
        });

        return {
            hasSurvey: true,
            accessLevel,
            suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
            suppressedRows: aggregateRows.suppressedRows,
            fullRows:
                accessLevel === "owner" &&
                aggregateRows.hasPublicAggregateSuppressionEnabled
                    ? aggregateRows.fullRows
                    : undefined,
        };
    }

    const [activeSurveyConfig, definitions] = await Promise.all([
        getActiveSurveyConfigRecord({
            db,
            conversationId: conversation.conversationId,
        }),
        loadSurveyDefinitions({
            db,
            conversationId: conversation.conversationId,
        }),
    ]);
    const projectQuestions = definitions.project?.definition?.questions ?? [];
    const hasCurrentSurvey =
        activeSurveyConfig !== undefined || projectQuestions.length > 0;
    const emptyResults = {
        hasSurvey: false,
        accessLevel,
        suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        suppressedRows: [],
    };
    if (
        !hasCurrentSurvey &&
        checkpointViewSnapshotId === undefined &&
        !conversation.isClosed
    ) {
        return emptyResults;
    }
    const selection = await getOpinionGroupAnalysisSelection({
        db,
        conversationId: conversation.conversationId,
        analysisView,
        checkpointViewSnapshotId,
        displayLanguage,
    });
    if (
        selection.surveySource === undefined ||
        selection.conversationViewSnapshot === undefined ||
        (!hasCurrentSurvey &&
            checkpointViewSnapshotId === undefined &&
            selection.closedAnalysisSelection?.servedInputMode !== "closing")
    ) {
        return emptyResults;
    }
    const snapshot = await getPolisSurveyAggregateSnapshot({
        db,
        viewSnapshotId:
            selection.conversationViewSnapshot.conversationViewSnapshotId,
        candidateId: selection.candidate?.candidateId,
        surveySource: selection.surveySource,
    });
    if (snapshot === undefined) return emptyResults;

    const suppression =
        activeSurveyConfig === undefined
            ? new Map<string, boolean>()
            : getCurrentPublicSuppressionByQuestionId({ activeSurveyConfig });
    for (const question of projectQuestions) {
        suppression.set(
            question.id,
            question.isPublicAggregateSuppressionEnabled,
        );
    }
    const aggregateRows = await fetchSurveyAggregateRowsFromSnapshot({
        db,
        conversationId: conversation.conversationId,
        surveyAggregateSnapshotId: snapshot.id,
        overallSurveyAggregateSnapshotId: snapshot.overallId,
        // Frozen aggregates belong to the original groups. On a replacement
        // frame show only the overall rows; the original checkpoint keeps its groups.
        selectedCandidateId:
            snapshot.source.kind === "polis_frame"
                ? snapshot.source.candidateId
                : undefined,
        displayLanguage,
        useSystemDescriptions:
            selection.candidate?.useSystemDescriptions ?? false,
        currentPublicSuppressionByQuestionId: suppression,
    });

    // Historical frames may still point at an empty snapshot from a retired
    // text-only survey. A saved choice report still has aggregate rows.
    if (!hasCurrentSurvey && aggregateRows.suppressedRows.length === 0)
        return emptyResults;

    return {
        hasSurvey: true,
        accessLevel,
        suppressionThreshold: snapshot.suppressionThreshold,
        source: snapshot.source,
        suppressedRows: aggregateRows.suppressedRows,
        fullRows:
            accessLevel === "owner" &&
            aggregateRows.hasPublicAggregateSuppressionEnabled
                ? aggregateRows.fullRows
                : undefined,
    };
}

export async function fetchSurveyCompletionCounts({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
}): Promise<{
    hasSurvey: boolean;
    counts: SurveyCompletionCounts;
}> {
    const conversation = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });

    const context = await loadSurveyResultsContext({
        db,
        conversationId: conversation.conversationId,
        conversationType: conversation.conversationType,
    });

    return {
        hasSurvey: context.activeSurveyConfig !== undefined,
        counts: buildSurveyCompletionCounts({ context }),
    };
}

async function persistSurveyAnswer({
    db,
    conversationId,
    surveyResponseId,
    question,
    previousAnswer,
    answer,
    now,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    surveyResponseId: number;
    question: ActiveSurveyQuestionRecord;
    previousAnswer: StoredSurveyAnswer | undefined;
    answer: SurveyAnswerSubmission | null;
    now: Date;
}): Promise<StoredSurveyAnswer | undefined> {
    const selectedSlugIds = new Set(answer?.optionSlugIds);
    const selectedOptions = question.options.filter((option) =>
        selectedSlugIds.has(option.slugId),
    );
    if (
        previousAnswer?.optionSlugIds.some(
            (slugId) => !selectedSlugIds.has(slugId),
        )
    ) {
        const selectedIds = selectedOptions.map((option) => option.id);
        await db
            .update(surveyAnswerOptionTable)
            .set({ deletedAt: now })
            .where(
                and(
                    eq(
                        surveyAnswerOptionTable.surveyAnswerId,
                        previousAnswer.answerId,
                    ),
                    isNull(surveyAnswerOptionTable.deletedAt),
                    selectedIds.length === 0
                        ? undefined
                        : notInArray(
                              surveyAnswerOptionTable.surveyQuestionOptionId,
                              selectedIds,
                          ),
                ),
            );
    }
    if (answer === null && question.isRequired) {
        if (previousAnswer !== undefined) {
            await db
                .update(surveyAnswerTable)
                .set({ deletedAt: now, updatedAt: now })
                .where(eq(surveyAnswerTable.id, previousAnswer.answerId));
        }
        return undefined;
    }

    const currentValues = {
        answeredQuestionSemanticVersion: question.currentSemanticVersion,
        updatedAt: now,
    };
    const savedAnswerRows = await db
        .insert(surveyAnswerTable)
        .values({
            ...currentValues,
            surveyResponseId,
            conversationId,
            surveyQuestionId: question.id,
            createdAt: now,
        })
        .onConflictDoUpdate({
            target: [
                surveyAnswerTable.surveyResponseId,
                surveyAnswerTable.surveyQuestionId,
            ],
            targetWhere: isNull(surveyAnswerTable.deletedAt),
            set: currentValues,
        })
        .returning({ id: surveyAnswerTable.id });
    const savedAnswer = savedAnswerRows.at(0);
    if (savedAnswer === undefined)
        throw httpErrors.internalServerError(
            "Survey answer could not be saved",
        );

    const previousSelectedSlugIds = new Set(
        previousAnswer?.optionSlugIds ?? [],
    );
    const changedOptions = selectedOptions.filter(
        (option) => !previousSelectedSlugIds.has(option.slugId),
    );
    if (changedOptions.length > 0) {
        await db
            .insert(surveyAnswerOptionTable)
            .values(
                changedOptions.map((option) => ({
                    surveyAnswerId: savedAnswer.id,
                    surveyQuestionId: question.id,
                    surveyQuestionOptionId: option.id,
                })),
            )
            .onConflictDoNothing();
    }
    return {
        answerId: savedAnswer.id,
        answeredQuestionSemanticVersion: question.currentSemanticVersion,
        optionSlugIds: selectedOptions.map((option) => option.slugId),
    };
}

type GetSurveyEmailUpdateAction = (params: {
    database: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
}) => Promise<ConversationEmailUpdateOnboardingAction | undefined>;

async function getSurveyWriteParticipationStatus({
    db,
    status,
    participantId,
    conversationSlugId,
    skipEmailUpdateConsent,
    getEmailUpdateOnboardingAction,
}: {
    db: PostgresJsDatabase;
    status: SurveyStatusCheckResponse;
    participantId: string;
    conversationSlugId: string;
    skipEmailUpdateConsent: boolean;
    getEmailUpdateOnboardingAction: GetSurveyEmailUpdateAction;
}): Promise<ConversationParticipationStatus> {
    const gate = status.surveyGate;
    const reason = getParticipationBlockedReasonFromSurveyGateStatus({
        surveyGateStatus: gate.status,
    });
    if (reason !== undefined) {
        return {
            status: "onboarding_required",
            nextStep: {
                kind: "survey",
                routeResolution: status.routeResolution,
            },
        };
    }
    const action = skipEmailUpdateConsent
        ? undefined
        : await getEmailUpdateOnboardingAction({
              database: db,
              userId: participantId,
              conversationSlugId,
          });
    return action === undefined
        ? { status: "ready" }
        : {
              status: "onboarding_required",
              nextStep: { kind: "email_updates", action },
          };
}

export async function saveSurveyAnswer({
    db: database,
    conversationSlugId,
    questionSlugId,
    expectedQuestionSemanticVersion,
    knownSurveyRevision,
    answer,
    didWrite,
    userAgent,
    now,
    currentDisplayLanguage,
    valkey,
    skipEmailUpdateConsent,
    getEmailUpdateOnboardingAction,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    questionSlugId: string;
    expectedQuestionSemanticVersion: number;
    knownSurveyRevision: number;
    answer: SurveyAnswerSubmission | null;
    didWrite: string;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    valkey?: Valkey;
    skipEmailUpdateConsent: boolean;
    getEmailUpdateOnboardingAction: GetSurveyEmailUpdateAction;
}): Promise<SurveyAnswerSaveResponse> {
    const db = getPrimaryDatabase(database);
    const participationCheck = await checkConversationParticipation({
        db,
        conversationSlugId,
        didWrite,
        userAgent,
        now,
        currentDisplayLanguage,
        requireCompletedSurvey: false,
    });
    if (!participationCheck.success) {
        return participationCheck;
    }

    const participantId = participationCheck.participantId;
    const conversation = buildSurveyAnalysisRefreshContext({
        conversationId: participationCheck.conversationId,
        slugId: conversationSlugId,
        conversationType: participationCheck.conversationType,
        rankingMode: participationCheck.rankingMode,
        prioritizationType: participationCheck.prioritizationType,
    });

    const surveyTransition = await db.transaction(async (tx) => {
        await lockSurveyParticipantWrite({
            db: tx,
            conversationId: conversation.conversationId,
            participantId,
            expectedParticipationMode: participationCheck.participationMode,
            allowClosed: false,
        });
        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId,
        });
        const loadedSurveyState = walkthrough.activity;
        const previousStatus = deriveWalkthroughStatus(walkthrough);
        const activeSurveyConfig = loadedSurveyState.activeSurveyConfig;
        const storedQuestion = activeSurveyConfig?.questions.find(
            (question) => question.slugId === questionSlugId,
        );
        async function recoverChangedSurvey() {
            const previousRecovery = walkthrough.recoveryFor(loadedSurveyState);
            const recovery: SurveyAnswerRecovery =
                previousRecovery.kind === "survey" &&
                previousRecovery.form.questions.some(
                    (q) => q.questionSlugId === questionSlugId,
                )
                    ? {
                          ...previousRecovery,
                          routeResolution: {
                              kind: "question",
                              questionSlugId,
                          },
                      }
                    : previousRecovery;
            // Optional saved responses stay valid, but an unsaved draft must not
            // be silently reinterpreted as an answer to different wording.
            return {
                response: {
                    success: false,
                    reason: "survey_changed",
                    participationStatus:
                        await getSurveyWriteParticipationStatus({
                            db: tx,
                            status: previousStatus,
                            participantId,
                            conversationSlugId,
                            skipEmailUpdateConsent,
                            getEmailUpdateOnboardingAction,
                        }),
                    recovery,
                } satisfies SurveyAnswerSaveResponse,
                analysisRefreshScheduled: false,
            };
        }

        const project = walkthrough.project;
        const projectQuestion = project?.questions.find(
            (q) => q.questionSlugId === questionSlugId,
        );
        if (project && projectQuestion) {
            if (
                (projectQuestion.definition.semanticVersion ?? 1) !==
                expectedQuestionSemanticVersion
            )
                return await recoverChangedSurvey();
            const firstProjectAnswer = !project.questions.some(
                (q) => q.answer !== undefined,
            );
            projectQuestion.answer = await saveParticipantProjectAnswer({
                db: tx,
                projectId: project.projectId,
                userId: participantId,
                question: projectQuestion,
                answer,
                now,
            });
            const recovery = walkthrough.recoveryFor(loadedSurveyState);
            if (recovery.kind !== "survey")
                throw new Error("Missing survey after answer");
            const status = walkthroughStatus(recovery);
            return {
                analysisRefreshScheduled: false,
                response: {
                    success: true,
                    surveyConfigId: recovery.form.surveyConfigId,
                    currentRevision: recovery.form.currentRevision,
                    savedQuestion: savedFormQuestion({
                        recovery,
                        questionSlugId,
                    }),
                    ...status,
                    justCompleted:
                        !previousStatus.surveyGate.canParticipate &&
                        status.surveyGate.canParticipate,
                    participationStatus:
                        await getSurveyWriteParticipationStatus({
                            db: tx,
                            status,
                            participantId,
                            conversationSlugId,
                            skipEmailUpdateConsent,
                            getEmailUpdateOnboardingAction,
                        }),
                    recovery:
                        knownSurveyRevision === recovery.form.currentRevision &&
                        !firstProjectAnswer
                            ? undefined
                            : recovery,
                } satisfies SurveyAnswerSaveResponse,
            };
        }
        if (
            activeSurveyConfig === undefined ||
            storedQuestion?.currentSemanticVersion !==
                expectedQuestionSemanticVersion
        ) {
            return await recoverChangedSurvey();
        }

        const question = storedQuestion;
        const previousSurveyGate = deriveSurveyGate({
            surveyState: loadedSurveyState,
            participantId,
        });
        if (answer !== null && !validateSurveyAnswer({ question, answer })) {
            if (
                knownSurveyRevision !== walkthrough.formVersion.currentRevision
            ) {
                return await recoverChangedSurvey();
            }
            throw httpErrors.badRequest("Invalid survey answer payload");
        }

        const responseRows = await tx
            .insert(surveyResponseTable)
            .values({
                participantId,
                conversationId: conversation.conversationId,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoUpdate({
                target: [
                    surveyResponseTable.conversationId,
                    surveyResponseTable.participantId,
                ],
                set: { updatedAt: now },
            })
            .returning({
                id: surveyResponseTable.id,
                createdAt: surveyResponseTable.createdAt,
                updatedAt: surveyResponseTable.updatedAt,
                completedAt: surveyResponseTable.completedAt,
                withdrawnAt: surveyResponseTable.withdrawnAt,
            });
        const response = responseRows.at(0);
        if (response === undefined)
            throw httpErrors.internalServerError(
                "Survey response could not be saved",
            );
        const shouldResetWithdrawnResponse = response.withdrawnAt !== null;

        const finalizeSurveyAnswerSave = async (
            answersByQuestionId: Map<number, StoredSurveyAnswer>,
        ) => {
            const nextSurveyState: SurveyParticipantState = {
                activeSurveyConfig,
                response: {
                    ...response,
                    withdrawnAt: null,
                    completedAt: shouldResetWithdrawnResponse
                        ? null
                        : response.completedAt,
                },
                answersByQuestionId,
            };
            const nextSurveyGate = deriveSurveyGate({
                surveyState: nextSurveyState,
                participantId,
            });
            const recovery = walkthrough.recoveryFor(nextSurveyState);
            if (recovery.kind !== "survey")
                throw new Error("Missing survey after answer");
            const status = walkthroughStatus(recovery);
            const justCompleted =
                previousSurveyGate.status !== "complete_valid" &&
                nextSurveyGate.status === "complete_valid";

            const participationStatus = await getSurveyWriteParticipationStatus(
                {
                    db: tx,
                    status,
                    participantId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                },
            );

            if (justCompleted) {
                await tx
                    .update(surveyResponseTable)
                    .set({ completedAt: now, updatedAt: now })
                    .where(eq(surveyResponseTable.id, response.id));
            }

            await queueConversationSurveyUpdatedEvent({
                db: tx,
                conversationSlugId,
                configChanged: false,
            });

            const analysisRefreshScheduled =
                shouldRecomputeAnalysisForSurveyTransition({
                    previousSurveyGateStatus: previousSurveyGate.status,
                    nextSurveyGateStatus: nextSurveyGate.status,
                })
                    ? await scheduleConversationAnalysisForParticipantSurveyTransition(
                          {
                              db: tx,
                              conversation,
                              participantId,
                          },
                      )
                    : false;

            return {
                response: {
                    success: true,
                    surveyGate: status.surveyGate,
                    participationStatus,
                    justCompleted:
                        !previousStatus.surveyGate.canParticipate &&
                        status.surveyGate.canParticipate,
                    surveyConfigId: recovery.form.surveyConfigId,
                    currentRevision: recovery.form.currentRevision,
                    savedQuestion: savedFormQuestion({
                        recovery,
                        questionSlugId,
                    }),
                    routeResolution: status.routeResolution,
                    recovery:
                        knownSurveyRevision === recovery.form.currentRevision &&
                        loadedSurveyState.response !== undefined
                            ? undefined
                            : recovery,
                } satisfies SurveyAnswerSaveResponse,
                analysisRefreshScheduled,
            };
        };

        if (shouldResetWithdrawnResponse) {
            await softDeleteSurveyResponseAnswers({
                db: tx,
                surveyResponseId: response.id,
                now,
            });
            await tx
                .update(surveyResponseTable)
                .set({ withdrawnAt: null, completedAt: null })
                .where(eq(surveyResponseTable.id, response.id));
        }
        const savedAnswer = await persistSurveyAnswer({
            db: tx,
            conversationId: conversation.conversationId,
            surveyResponseId: response.id,
            question,
            previousAnswer: loadedSurveyState.answersByQuestionId.get(
                question.id,
            ),
            answer,
            now,
        });
        const nextAnswersByQuestionId = new Map(
            loadedSurveyState.answersByQuestionId,
        );
        if (savedAnswer === undefined)
            nextAnswersByQuestionId.delete(question.id);
        else nextAnswersByQuestionId.set(question.id, savedAnswer);
        return await finalizeSurveyAnswerSave(nextAnswersByQuestionId);
    });

    const { analysisRefreshScheduled } = surveyTransition;

    if (analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation,
            valkey,
        });
    }

    return surveyTransition.response;
}

export async function withdrawSurveyResponse({
    db: database,
    conversationSlugId,
    expectedForm,
    projectId,
    didWrite,
    userAgent,
    now,
    currentDisplayLanguage,
    valkey,
    skipEmailUpdateConsent,
    getEmailUpdateOnboardingAction,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    expectedForm?: SurveyResponseWithdrawRequest["expectedForm"];
    projectId?: number;
    didWrite: string;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    valkey?: Valkey;
    skipEmailUpdateConsent: boolean;
    getEmailUpdateOnboardingAction: GetSurveyEmailUpdateAction;
}): Promise<SurveyResponseWithdrawResponse> {
    const db = getPrimaryDatabase(database);
    const participationCheck = await checkConversationParticipation({
        db,
        conversationSlugId,
        didWrite,
        userAgent,
        now,
        currentDisplayLanguage,
        requireCompletedSurvey: false,
        skipClosedCheck: true,
    });
    if (!participationCheck.success) {
        return participationCheck;
    }

    const participantId = participationCheck.participantId;
    const conversation = buildSurveyAnalysisRefreshContext({
        conversationId: participationCheck.conversationId,
        slugId: conversationSlugId,
        conversationType: participationCheck.conversationType,
        rankingMode: participationCheck.rankingMode,
        prioritizationType: participationCheck.prioritizationType,
    });

    const surveyTransition = await db.transaction(async (tx) => {
        await lockSurveyParticipantWrite({
            db: tx,
            conversationId: conversation.conversationId,
            participantId,
            expectedParticipationMode: participationCheck.participationMode,
            allowClosed: true,
        });
        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId,
        });
        const previousSurveyState = walkthrough.activity;
        const previousRecovery = walkthrough.recoveryFor(previousSurveyState);
        const activeSurveyConfig = previousSurveyState.activeSurveyConfig;
        if (
            expectedForm !== undefined &&
            (previousRecovery.kind !== "survey" ||
                expectedForm.surveyConfigId !==
                    previousRecovery.form.surveyConfigId ||
                expectedForm.currentRevision !==
                    previousRecovery.form.currentRevision)
        )
            throw httpErrors.conflict("Survey changed before withdrawal");
        const previousStatus = walkthroughStatus(previousRecovery);
        if (projectId !== undefined) {
            if (walkthrough.project?.projectId !== projectId)
                throw httpErrors.conflict("Project survey changed");
            await withdrawProjectAnswersInTransaction({
                db: tx,
                userId: participantId,
                projectId,
                now,
            });
            for (const q of walkthrough.project.questions) q.answer = undefined;
            const recovery = walkthrough.recoveryFor(previousSurveyState);
            return {
                recovery,
                analysisRefreshScheduled: false,
                participationStatus: await getSurveyWriteParticipationStatus({
                    db: tx,
                    status: walkthroughStatus(recovery),
                    participantId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                }),
            };
        }
        if (activeSurveyConfig === undefined) {
            // The active-form loader deliberately skips retired surveys. A
            // withdrawal still has to retire responses from the live form.
            const withdrawnRows = await tx
                .update(surveyResponseTable)
                .set({
                    withdrawnAt: now,
                    completedAt: null,
                    updatedAt: now,
                })
                .where(
                    and(
                        eq(
                            surveyResponseTable.conversationId,
                            conversation.conversationId,
                        ),
                        eq(surveyResponseTable.participantId, participantId),
                    ),
                )
                .returning({ id: surveyResponseTable.id });
            const withdrawn = withdrawnRows.at(0);
            if (withdrawn !== undefined) {
                await softDeleteSurveyResponseAnswers({
                    db: tx,
                    surveyResponseId: withdrawn.id,
                    now,
                });
                await queueConversationSurveyUpdatedEvent({
                    db: tx,
                    conversationSlugId,
                    configChanged: false,
                });
            }
        }
        if (
            activeSurveyConfig === undefined ||
            previousSurveyState.response === undefined
        ) {
            return {
                recovery: previousRecovery,
                analysisRefreshScheduled: false,
                participationStatus: await getSurveyWriteParticipationStatus({
                    db: tx,
                    status: previousStatus,
                    participantId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                }),
            };
        }
        const surveyResponseId = previousSurveyState.response.id;
        const previousSurveyGate = deriveSurveyGate({
            surveyState: previousSurveyState,
            participantId,
        });

        await softDeleteSurveyResponseAnswers({
            db: tx,
            surveyResponseId,
            now,
        });

        await tx
            .update(surveyResponseTable)
            .set({ withdrawnAt: now, completedAt: null, updatedAt: now })
            .where(eq(surveyResponseTable.id, surveyResponseId));

        const nextSurveyState: SurveyParticipantState = {
            activeSurveyConfig,
            response: {
                ...previousSurveyState.response,
                withdrawnAt: now,
                completedAt: null,
                updatedAt: now,
            },
            answersByQuestionId: new Map(),
        };
        const nextSurveyGate = deriveSurveyGate({
            surveyState: nextSurveyState,
            participantId,
        });
        const recovery = walkthrough.recoveryFor(nextSurveyState);
        const status = walkthroughStatus(recovery);
        await queueConversationSurveyUpdatedEvent({
            db: tx,
            conversationSlugId,
            configChanged: false,
        });
        // Optional answers affect Polis survey aggregates even when the
        // participant remains eligible for the numerical analysis.
        const removesPolisSurveyChoices =
            conversation.conversationType === "polis" &&
            previousSurveyState.response.withdrawnAt === null &&
            activeSurveyConfig.questions.some(
                (question) =>
                    (previousSurveyState.answersByQuestionId.get(question.id)
                        ?.optionSlugIds.length ?? 0) > 0,
            );
        const analysisRefreshScheduled =
            removesPolisSurveyChoices ||
            shouldRecomputeAnalysisForSurveyTransition({
                previousSurveyGateStatus: previousSurveyGate.status,
                nextSurveyGateStatus: nextSurveyGate.status,
            })
                ? await scheduleConversationAnalysisForParticipantSurveyTransition(
                      {
                          db: tx,
                          conversation,
                          participantId,
                      },
                  )
                : false;
        return {
            recovery,
            analysisRefreshScheduled,
            participationStatus: await getSurveyWriteParticipationStatus({
                db: tx,
                status,
                participantId,
                conversationSlugId,
                skipEmailUpdateConsent,
                getEmailUpdateOnboardingAction,
            }),
        };
    });

    const { analysisRefreshScheduled, ...surveyStatus } = surveyTransition;

    if (analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation,
            valkey,
        });
    }

    return {
        success: true,
        ...surveyStatus,
    };
}

export async function updateSurveyConfigByAuthor({
    db,
    conversationSlugId,
    userId,
    surveyConfig,
    now,
    googleCloudCredentials,
    valkey,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
    surveyConfig: SurveyConfig;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    valkey?: Valkey;
}): Promise<{
    currentRevision: number;
    surveyGate: SurveyGateSummary;
}> {
    const conversation = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });
    const existingSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId: conversation.conversationId,
    });
    await requirePremiumAccess({
        db,
        subject: getPremiumEntitlementSubjectForConversation({
            conversation: { projectId: conversation.projectId, userId },
        }),
        features: ["survey"],
        mode: existingSurveyConfig === undefined ? "creation" : "edit",
        now,
    });
    const multilingualSetting = await getConversationMultilingualSetting({
        db,
        conversationId: conversation.conversationId,
    });
    const analysisRefreshContext = buildSurveyAnalysisRefreshContext({
        conversationId: conversation.conversationId,
        slugId: conversation.slugId,
        conversationType: conversation.conversationType,
        rankingMode: conversation.rankingMode,
        prioritizationType: conversation.prioritizationType,
    });

    const surveyConfigUpdate = await db.transaction(async (tx) => {
        await lockConversationForSurveyEdit({
            db: tx,
            conversationId: conversation.conversationId,
        });
        const surveyConfigUpdateEffect = await setSurveyConfigForConversation({
            db: tx,
            conversationSlugId,
            conversationId: conversation.conversationId,
            surveyConfig,
            now,
            googleCloudCredentials,
            useGoogleLanguageDetection:
                multilingualSetting.dynamicTranslationEnabled,
        });

        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId: userId,
        });
        const { activeSurveyConfig } = walkthrough.activity;
        if (activeSurveyConfig === undefined) {
            throw httpErrors.internalServerError(
                "Survey config was not persisted",
            );
        }

        await queueConversationSurveyUpdatedEvent({
            db: tx,
            conversationSlugId,
            configChanged: true,
        });
        const analysisRefreshScheduled =
            shouldRecomputeAnalysisForSurveyConfigChange(
                surveyConfigUpdateEffect,
            ) &&
            (await scheduleConversationAnalysisForSurveyChange({
                db: tx,
                conversation: analysisRefreshContext,
            }));

        return {
            analysisRefreshScheduled,
            currentRevision: activeSurveyConfig.currentRevision,
            surveyGate: deriveWalkthroughStatus(walkthrough).surveyGate,
        };
    });

    if (surveyConfigUpdate.analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: analysisRefreshContext,
            valkey,
        });
    }

    return {
        currentRevision: surveyConfigUpdate.currentRevision,
        surveyGate: surveyConfigUpdate.surveyGate,
    };
}

export async function deleteSurveyConfigByAuthor({
    db,
    conversationSlugId,
    userId,
    now,
    valkey,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
    now: Date;
    valkey?: Valkey;
}): Promise<{
    surveyGate: SurveyGateSummary;
}> {
    const conversation = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });
    const analysisRefreshContext = buildSurveyAnalysisRefreshContext({
        conversationId: conversation.conversationId,
        slugId: conversation.slugId,
        conversationType: conversation.conversationType,
        rankingMode: conversation.rankingMode,
        prioritizationType: conversation.prioritizationType,
    });
    const surveyConfigDeleteResult = await db.transaction(async (tx) => {
        await lockConversationForSurveyEdit({
            db: tx,
            conversationId: conversation.conversationId,
        });
        const surveyConfigUpdateEffect = await setSurveyConfigForConversation({
            db: tx,
            conversationSlugId,
            conversationId: conversation.conversationId,
            surveyConfig: null,
            now,
        });
        await queueConversationSurveyUpdatedEvent({
            db: tx,
            conversationSlugId,
            configChanged: true,
        });
        const analysisRefreshScheduled =
            shouldRecomputeAnalysisForSurveyConfigChange(
                surveyConfigUpdateEffect,
            ) &&
            (await scheduleConversationAnalysisForSurveyChange({
                db: tx,
                conversation: analysisRefreshContext,
            }));

        return {
            analysisRefreshScheduled,
            surveyGate: (
                await getSurveyParticipationStatus({
                    db: tx,
                    conversationId: conversation.conversationId,
                    participantId: userId,
                })
            ).surveyGate,
        };
    });

    if (surveyConfigDeleteResult.analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: analysisRefreshContext,
            valkey,
        });
    }

    return {
        surveyGate: surveyConfigDeleteResult.surveyGate,
    };
}
