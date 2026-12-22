import { createHash } from "node:crypto";
import { resolveGeographicAnswer } from "./survey/geographicAnswer.js";
import {
    saveChangedAnswer,
    planSurveyAnswer,
    type AnswerChange,
} from "./survey/saveAnswer.js";
import {
    insertSurveyQuestion,
    replaceSurveyQuestions,
    retireSurvey,
} from "./survey/definition.js";
import { returnedRow } from "./survey/returnedRow.js";
import { requireParticipationAllowed } from "./participationRestriction.js";
import { isDeepStrictEqual } from "node:util";
import { lockGatheringIdentity } from "./gatheringAccess.js";
import { matchLegacySurveyGroups } from "./legacySurveyGroups.js";
import { readCapturedProjectSurveyWording } from "./projectSurveyTranslation.js";
import { readComparisonCheckpointSnapshot } from "./comparison.js";
import {
    comparisonCounters,
    readServedComparisonSnapshot,
} from "./comparisonCloseSelection.js";
import { enqueueRankingRefreshes } from "./comparisonQueue.js";
import {
    wakeProjectSurveyAnalysis,
    type ProjectSurveyRefreshes,
} from "./projectSurveyAnalysis.js";
import { httpErrors } from "@fastify/sensible";
import type { z } from "zod";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";
import {
    lockSurveyActivity,
    loadSurveyActivity,
    requireLockedSurveyEdit,
} from "./activitySurveyAccess.js";
import {
    readParticipantProjectSurveyDisplay,
    hasConfiguredSurvey,
    lockActiveSurveyParticipant,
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
    exists,
    isNotNull,
    isNull,
    not,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import {
    conversationContentTable,
    conversationTable,
    conversationViewSnapshotTable,
    comparisonAnswerTable,
    comparisonResponseTable,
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
    surveyAnswerTable,
    surveyConfigTable,
    surveyQuestionTable,
    surveyGeographicChoiceTable,
    surveyQuestionOptionContentTable,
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
import { enqueueConversationForMathWork } from "@/shared-backend/analysisScheduler.js";
import { shouldRecomputeAnalysisForSurveyConfigChange } from "@/shared-backend/surveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";
import {
    surveyAllowsExistingParticipation,
    deriveWalkthroughStatus,
    getActiveSurveyConfigRecord,
    activitySurveyVersion,
    latestActivitySurvey,
    type LatestActivitySurvey,
    legacySurveyRevision,
    loadWalkthrough,
    surveyQuestionToConfig,
    validateSurveyAnswer,
    type ActiveSurveyQuestionRecord,
    type SurveyParticipantState,
} from "./surveyParticipation.js";
import {
    hasActiveSurveyAnswers,
    withdrawOwnedSurveyResponse,
} from "./surveyAnswerOptions.js";
import {
    type AnalysisView,
    type ConversationType,
    type RankingMode,
    type SurveyAggregateRow,
    type SurveyQuestionResultDisplayContent,
    type SurveyAggregateSuppressionReason,
    type SurveyAnswerSubmission,
    type SurveyCompletionCounts,
    type SurveyConfig,
    type SurveyResultsAccessLevel,
} from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    Dto,
    ConversationParticipationStatus,
    ConversationEmailUpdateOnboardingAction,
    SurveyAnswerSaveResponse,
    SurveyAnswerRecovery,
    SurveyStatusCheckResponse,
    SurveyResponseWithdrawRequest,
    SurveyFormSnapshot,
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
    polisResultTarget,
    type PolisResultTarget,
    type PolisSurveySource,
} from "./opinionGroupAnalysis.js";
import {
    buildContentBlockLanguageDetectionCorpus,
    buildSurveyLanguageDetectionCorpus,
    type ContentLanguageMetadata,
    resolveContentLanguageMetadata,
    UNKNOWN_CONTENT_LANGUAGE_METADATA,
} from "./contentLanguageMetadata.js";
import {
    buildConversationLanguageDetectionCorpus,
    buildGoogleConversationLanguageDetectionCorpus,
} from "./conversationLanguage.js";
import {
    fetchCurrentSurveyQuestionSources,
    scheduleSurveyTranslations,
    type SurveyQuestionContentSource,
} from "./contentTranslation.js";
import { readConversationTranslationPolicy } from "./conversationTranslationPolicy.js";
import { wakeTranslationWorker } from "./translationWakeup.js";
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
    expectedContentId,
    surveyConfig,
    googleCloudCredentials,
    useGoogleLanguageDetection,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    expectedContentId?: number;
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
        .where(
            and(
                eq(conversationTable.id, conversationId),
                expectedContentId === undefined
                    ? undefined
                    : eq(conversationContentTable.id, expectedContentId),
            ),
        )
        .limit(1);
    const conversationContent = conversationContentRows.at(0);
    if (conversationContent === undefined) {
        if (expectedContentId !== undefined)
            throw httpErrors.conflict("Activity content changed");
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

    try {
        await enqueueRankingRefreshes({
            valkey,
            targets: [{ conversationId, conversationSlugId }],
            weight: 0,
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

export async function lockConversationForSurveyEdit({
    db,
    conversationSlugId,
    userId,
    expectedQvSurvey,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    userId: string;
    expectedQvSurvey?: SurveyConfig | null;
}) {
    const scope = { db, conversationSlugId, userId };
    await lockSurveyActivity(scope);
    const activity = await requireLockedSurveyEdit(scope);
    if (expectedQvSurvey !== undefined) {
        if (activity.prioritizationType !== "qv") throw httpErrors.notFound();
        const current = await getSurveyConfigForConversation({
            db,
            conversationId: activity.conversationId,
        });
        if (!isDeepStrictEqual(current ?? null, expectedQvSurvey))
            throw httpErrors.conflict("Activity survey changed");
    }
    return buildSurveyAnalysisRefreshContext(activity);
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
                isNull(conversationTable.deletedAt),
                isNull(projectTable.deletedAt),
            ),
        )
        .for("key share");
    const conversation = conversations.at(0);
    if (!conversation) throw httpErrors.notFound("Conversation not found");
    if (
        !allowClosed &&
        (conversation.mode !== expectedParticipationMode ||
            conversation.isClosed)
    )
        throw httpErrors.conflict("Conversation participation changed");
}

export function needsSurveyPublication({
    conversation,
    effect,
}: {
    conversation: SurveyAnalysisRefreshContext;
    effect: SurveyConfigUpdateEffect;
}) {
    if (conversation.conversationType === "gathering") return false;
    if (
        conversation.conversationType === "prioritizing" &&
        conversation.prioritizationType === "qv"
    )
        return shouldRecomputeAnalysisForSurveyConfigChange(effect);
    return effect.previousRequiresSurvey || effect.nextRequiresSurvey;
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
        .where(
            and(
                eq(opinionTable.conversationId, conversation.conversationId),
                eq(voteTable.authorId, participantId),
                isNotNull(voteTable.currentContentId),
                isNotNull(opinionTable.currentContentId),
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

export async function setSurveyConfigForConversation({
    db,
    conversationSlugId,
    conversationId,
    surveyConfig,
    now,
    googleCloudCredentials,
    useGoogleLanguageDetection = false,
    sourceLanguageMetadata,
    expectedVersion,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    conversationId: number;
    surveyConfig: SurveyConfig | null;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    useGoogleLanguageDetection?: boolean;
    sourceLanguageMetadata?: ContentLanguageMetadata;
    expectedVersion?: string;
}): Promise<SurveyConfigUpdateEffect> {
    const latest = await latestActivitySurvey({ db, conversationId });
    if (
        expectedVersion !== undefined &&
        expectedVersion !==
            activitySurveyVersion({ conversationSlugId, latest })
    )
        throw httpErrors.conflict("Activity survey changed");
    const previousSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
        latestActivity: latest ?? null,
    });
    const previousRequiresSurvey =
        (previousSurveyConfig?.questions.length ?? 0) > 0;
    if (!surveyConfig?.questions.length) {
        if (previousSurveyConfig !== undefined) {
            await retireSurvey({
                db,
                owner: { conversationId },
                surveyConfigId: previousSurveyConfig.id,
                now,
            });
        }
        return {
            previousRequiresSurvey,
            nextRequiresSurvey: false,
            didQuestionEligibilityChange: previousRequiresSurvey,
            currentQuestionSources: [],
        };
    }

    const surveySourceLanguageMetadata =
        sourceLanguageMetadata ??
        (await resolveSurveyBlockLanguageMetadata({
            db,
            conversationId,
            surveyConfig,
            googleCloudCredentials,
            useGoogleLanguageDetection,
        }));

    if (previousSurveyConfig === undefined) {
        const insertedSurveyConfig = await db
            .insert(surveyConfigTable)
            .values({
                conversationId,
                currentRevision: (latest?.currentRevision ?? 0) + 1,

                createdAt: now,
                updatedAt: now,
                deletedAt: null,
            })
            .returning({ id: surveyConfigTable.id });

        const surveyConfigId = returnedRow(insertedSurveyConfig).id;
        const currentQuestionSources: SurveyQuestionContentSource[] = [];
        for (const question of surveyConfig.questions) {
            currentQuestionSources.push({
                conversationId,
                conversationSlugId,
                ...(await insertSurveyQuestion({
                    db,
                    surveyConfigId,
                    owner: { conversationId },
                    question,
                    now,
                    sourceLanguageMetadata: surveySourceLanguageMetadata,
                })),
            });
        }
        return {
            previousRequiresSurvey,
            nextRequiresSurvey: true,
            didQuestionEligibilityChange: true,
            currentQuestionSources,
        };
    }

    const { didQuestionEligibilityChange } = await replaceSurveyQuestions({
        db,
        existingSurveyConfig: previousSurveyConfig,
        owner: { conversationId },
        surveyConfig,
        now,
        sourceLanguageMetadata: surveySourceLanguageMetadata,
    });

    return {
        previousRequiresSurvey,
        nextRequiresSurvey: true,
        didQuestionEligibilityChange,
        currentQuestionSources: [],
    };
}

export async function getSurveyConfigForConversation({
    db,
    conversationId,
    latestActivity,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    latestActivity?: LatestActivitySurvey;
}): Promise<SurveyConfig | undefined> {
    const activeSurveyConfig = await getActiveSurveyConfigRecord({
        db,
        conversationId,
        latestActivity,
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

export function surveyReviewToken({
    form,
    userId,
}: {
    form: SurveyFormSnapshot;
    userId: string | undefined;
}): string {
    return createHash("sha256")
        .update(
            JSON.stringify([
                userId,
                form.surveyConfigId,
                form.currentRevision,
                form.projectSurvey?.projectId,
                form.questions.map((q) => [
                    q.questionSlugId,
                    q.currentSemanticVersion,
                    q.answeredQuestionSemanticVersion,
                    q.isPassed,
                    q.isStale,
                    q.currentAnswer?.optionSlugIds.toSorted(),
                    Object.entries(
                        q.currentAnswer?.optionTextValues ?? {},
                    ).sort(),
                ]),
            ]),
        )
        .digest("hex");
}

function reviewedRecovery({
    recovery,
    userId,
}: {
    recovery: SurveyAnswerRecovery;
    userId: string | undefined;
}): SurveyAnswerRecovery {
    if (recovery.kind !== "survey" || userId === undefined) return recovery;
    return {
        ...recovery,
        form: {
            ...recovery.form,
            reviewToken: surveyReviewToken({ form: recovery.form, userId }),
        },
    };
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
    scopedRevision,
    headerDisplayLanguage,
    displayLanguageSource,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    participantId: string | undefined;
    scopedRevision?: boolean;
    headerDisplayLanguage?: SupportedDisplayLanguageCodes;
    displayLanguageSource?: "account" | "request";
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const walkthrough = await loadWalkthrough({
                db: tx,
                conversationSlugId,
                participantId,
                scopedRevision,
            });
            const recovery = reviewedRecovery({
                recovery: walkthrough.recoveryFor(walkthrough.activity),
                userId: participantId,
            });
            if (recovery.kind !== "survey")
                throw httpErrors.notFound("Survey not found");
            const project = walkthrough.project;
            return {
                ...recovery.form,
                projectTranslations:
                    project?.questions.length && headerDisplayLanguage
                        ? await readParticipantProjectSurveyDisplay({
                              db: tx,
                              project,
                              conversationSlugId,
                              participantId,
                              displayLanguageSource,
                              headerDisplayLanguage,
                          })
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

interface SurveyAggregateRowsFromSnapshot {
    questionDisplayContents?: SurveyQuestionResultDisplayContent[];
    suppressedRows: SurveyAggregateRow[];
    fullRows: SurveyAggregateRow[];
    hasPublicAggregateSuppressionEnabled: boolean;
}

async function fetchSurveyAggregateRowsFromSnapshot({
    db,
    suppressionThreshold,
    conversationId,
    conversationSlugId,
    surveyAggregateSnapshotId,
    overallSurveyAggregateSnapshotId,
    selectedCandidateId,
    legacyGroups,
    displayLanguage,
    useSystemDescriptions,
}: {
    db: PostgresJsDatabase;
    suppressionThreshold: number;
    conversationId: number;
    conversationSlugId: string;
    surveyAggregateSnapshotId: number;
    overallSurveyAggregateSnapshotId: number;
    selectedCandidateId: number | undefined;
    legacyGroups: Awaited<ReturnType<typeof matchLegacySurveyGroups>>;
    displayLanguage: SupportedDisplayLanguageCodes;
    useSystemDescriptions: boolean;
}): Promise<SurveyAggregateRowsFromSnapshot> {
    const aggregateRows = await db
        .select({
            scope: surveyAggregateResultTable.scope,
            groupId: opinionGroupTable.id,
            groupKey: opinionGroupTable.key,
            systemDescriptionId: opinionGroupLineageTable.systemDescriptionId,
            adminDescriptionId: opinionGroupLineageTable.adminDescriptionId,
            questionId: sql<string>`coalesce(${surveyAggregateQuestionTable.questionSlugId}, ${surveyAggregateQuestionTable.projectQuestionId}::text)`,
            questionType: surveyAggregateQuestionTable.questionType,
            projectQuestionId: surveyAggregateQuestionTable.projectQuestionId,
            sourceId: surveyAggregateQuestionTable.sourceId,
            question: surveyAggregateQuestionTable.questionText,
            questionOrder: surveyAggregateQuestionTable.questionOrder,
            isPublicAggregateSuppressionEnabled:
                surveyAggregateQuestionTable.isPublicAggregateSuppressionEnabled,
            currentSuppression:
                surveyQuestionTable.isPublicAggregateSuppressionEnabled,
            optionId: sql<string>`coalesce(${surveyAggregateOptionTable.optionSlugId}, ${surveyAggregateOptionTable.projectOptionId}::text)`,
            option: surveyAggregateOptionTable.optionText,
            optionOrder: surveyAggregateOptionTable.optionOrder,
            directory: exists(
                db
                    .select({ id: surveyGeographicChoiceTable.optionId })
                    .from(surveyGeographicChoiceTable)
                    .where(
                        eq(
                            surveyGeographicChoiceTable.optionId,
                            sql<number>`coalesce(${surveyAggregateOptionTable.surveyQuestionOptionId}, ${surveyQuestionOptionContentTable.surveyQuestionOptionId})`,
                        ),
                    ),
            ),
            suppressedCount: surveyAggregateResultTable.suppressedCount,
            suppressedPercentage:
                surveyAggregateResultTable.suppressedPercentage,
            fullCount: surveyAggregateResultTable.fullCount,
            respondentCount: surveyAggregateResultTable.respondentCount,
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
        .leftJoin(
            surveyQuestionOptionContentTable,
            eq(
                surveyQuestionOptionContentTable.id,
                surveyAggregateOptionTable.optionContentId,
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
            surveyQuestionTable,
            or(
                and(
                    eq(surveyQuestionTable.conversationId, conversationId),
                    eq(
                        surveyQuestionTable.slugId,
                        surveyAggregateQuestionTable.questionSlugId,
                    ),
                ),
                and(
                    eq(surveyQuestionTable.projectId, projectTable.id),
                    eq(
                        surveyQuestionTable.projectQuestionId,
                        surveyAggregateQuestionTable.projectQuestionId,
                    ),
                    isNotNull(surveyQuestionTable.currentContentId),
                ),
            ),
        )
        .leftJoin(
            opinionGroupTable,
            legacyGroups?.join ??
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
                                  legacyGroups?.candidateId ??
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
    const hiddenDirectories = new Set(
        aggregateRows
            .filter((row) => row.directory && row.isSuppressed)
            .map((row) => row.questionId),
    );
    const suppressedBlocks = new Map<
        string,
        SurveyAggregateSuppressionReason
    >();
    const blockKey = (row: (typeof aggregateRows)[number]) =>
        `${row.questionId}:${row.groupKey ?? ""}`;
    for (const row of aggregateRows) {
        if (row.isSuppressed) {
            if (row.suppressionReason === null) {
                throw httpErrors.internalServerError(
                    "Suppressed survey aggregate row is missing suppression reason",
                );
            }
            suppressedBlocks.set(blockKey(row), row.suppressionReason);
        }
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

    const remaining = new Map<string, Map<string, number>>();
    for (const row of aggregateRows) {
        if (suppressedBlocks.has(blockKey(row))) continue;
        const options =
            remaining.get(row.questionId) ?? new Map<string, number>();
        const delta = row.scope === "overall" ? row.fullCount : -row.fullCount;
        options.set(row.optionId, (options.get(row.optionId) ?? 0) + delta);
        remaining.set(row.questionId, options);
    }
    const hiddenGroups = new Set<string>();
    for (const [questionId, options] of remaining) {
        if (
            Array.from(options.values()).some(
                (count) => count > 0 && count < suppressionThreshold,
            )
        )
            hiddenGroups.add(questionId);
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
            row.isPublicAggregateSuppressionEnabled ||
            (row.currentSuppression ?? row.projectQuestionId !== null);
        hasPublicAggregateSuppressionEnabled ||=
            isPublicAggregateSuppressionEnabled;
        if (row.directory && row.fullCount === 0) continue;

        if (!row.isSuppressed && row.suppressedCount === null) {
            throw httpErrors.internalServerError(
                "Unsuppressed survey aggregate row is missing count",
            );
        }
        const clusterId = row.groupKey ?? "";
        const full: SurveyAggregateRow = {
            scope: row.scope === "overall" ? "overall" : "cluster",
            surveyScope:
                row.projectQuestionId === null ? "activity" : "project",
            clusterId,
            clusterLabel:
                row.groupId === null
                    ? ""
                    : (descriptionsByGroupId.get(row.groupId)?.label ??
                      `Group ${clusterId}`),
            questionId: row.questionId,
            questionType: row.questionType,
            question: row.question,
            optionId: row.optionId,
            option: row.option,
            count: row.fullCount,
            respondentCount: row.respondentCount ?? undefined,
            percentage: row.fullPercentage ?? undefined,
            isSuppressed: false,
            isPublicAggregateSuppressionEnabled,
            suppressionReason: undefined,
        };
        fullRows.push(full);
        if (!isPublicAggregateSuppressionEnabled) {
            suppressedRows.push(full);
            continue;
        }
        if (hiddenDirectories.has(row.questionId)) continue;
        const hideGroups =
            row.scope === "opinion_group" && hiddenGroups.has(row.questionId);
        if (hideGroups && row.directory) continue;
        const suppressionReason =
            suppressedBlocks.get(blockKey(row)) ??
            (hideGroups ? "cluster_deductive_disclosure" : undefined);
        const isSuppressed = suppressionReason !== undefined;
        suppressedRows.push({
            ...full,
            count: isSuppressed
                ? undefined
                : (row.suppressedCount ?? undefined),
            respondentCount: isSuppressed ? undefined : full.respondentCount,
            percentage: isSuppressed
                ? undefined
                : (row.suppressedPercentage ?? undefined),
            isSuppressed,
            suppressionReason,
        });
    }

    // A regrouped frame reuses the captured catalogue, not the live survey.
    const sources = new Set(
        aggregateRows.flatMap((row) =>
            row.projectQuestionId === null ? [] : [row.sourceId],
        ),
    );
    const [sourceId] = sources;
    const wording =
        sources.size === 1 && sourceId != null
            ? await readCapturedProjectSurveyWording({
                  db,
                  conversationId,
                  conversationSlugId,
                  displayLanguage,
                  reference: { sourceId },
                  rows: suppressedRows,
              })
            : undefined;
    return {
        suppressedRows: wording
            ? suppressedRows.map(wording.localize)
            : suppressedRows,
        fullRows: wording ? fullRows.map(wording.localize) : fullRows,
        questionDisplayContents: wording?.readings,
        hasPublicAggregateSuppressionEnabled,
    };
}

async function getPolisSurveyAggregateSnapshot({
    db,
    candidate,
    surveySource,
}: {
    db: PostgresJsDatabase;
    candidate: OpinionGroupAnalysisSelection["candidate"];
    surveySource: PolisSurveySource;
}): Promise<
    | {
          id: number;
          overallId: number;
          suppressionThreshold: number;
          legacyGroups?: Awaited<ReturnType<typeof matchLegacySurveyGroups>>;
          source: NonNullable<SurveyResultsAggregatedResponse["source"]>;
      }
    | undefined
> {
    const { viewSnapshotId } = surveySource;
    const aggregate = surveyAggregateSnapshotTable;
    if (surveySource.kind === "frame") {
        const rows = await db
            .select({
                id: aggregate.id,
                originalAggregateId: aggregate.sourceSurveyAggregateSnapshotId,
                hasOverall: exists(
                    db
                        .select({
                            id: surveyAggregateResultTable.surveyAggregateSnapshotId,
                        })
                        .from(surveyAggregateResultTable)
                        .where(
                            and(
                                eq(
                                    surveyAggregateResultTable.surveyAggregateSnapshotId,
                                    aggregate.id,
                                ),
                                eq(surveyAggregateResultTable.scope, "overall"),
                            ),
                        ),
                ).mapWith(Boolean),
                captureId: aggregate.surveyChoiceCaptureId,
                analysisSnapshotId: aggregate.analysisSnapshotId,
                suppressionThreshold: aggregate.suppressionThreshold,
            })
            .from(aggregate)
            .where(eq(aggregate.id, surveySource.aggregateSnapshotId));
        const row = rows.at(0);
        if (row === undefined) return undefined;
        const legacyGroups =
            candidate !== undefined &&
            row.captureId === null &&
            row.originalAggregateId === null &&
            row.analysisSnapshotId === candidate.snapshotId
                ? await matchLegacySurveyGroups({
                      db,
                      aggregateId: row.id,
                      selected: candidate,
                  })
                : undefined;
        return {
            id: row.id,
            overallId: row.hasOverall
                ? row.id
                : (row.originalAggregateId ?? row.id),
            suppressionThreshold: row.suppressionThreshold,
            legacyGroups,
            source: {
                kind: "polis_frame",
                viewSnapshotId,
                candidateId: candidate?.candidateId,
            },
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

// A checkpoint can outlive the survey configuration. Check for a retained
// choice result without loading, localizing or disclosing any answer counts.
export async function hasRetainedMappingSurvey({
    db,
    surveySource,
}: {
    db: PostgresJsDatabase;
    surveySource: PolisSurveySource | undefined;
}) {
    if (!surveySource?.canUseRetiredSurvey) return false;
    const snapshot = await getPolisSurveyAggregateSnapshot({
        db,
        surveySource,
        candidate: undefined,
    });
    if (!snapshot) return false;
    const rows = await db
        .select({ id: surveyAggregateResultTable.surveyAggregateSnapshotId })
        .from(surveyAggregateResultTable)
        .where(
            eq(
                surveyAggregateResultTable.surveyAggregateSnapshotId,
                snapshot.overallId,
            ),
        )
        .limit(1);
    return rows.length > 0;
}

interface SurveyAggregateRead {
    conversationSlugId: string;
    analysisView: AnalysisView | undefined;
    accessLevel: SurveyResultsAccessLevel;
    displayLanguage: SupportedDisplayLanguageCodes;
}

type SurveyAggregateResults = Omit<
    SurveyResultsAggregatedResponse,
    "questionDisplayContents"
> & {
    questionDisplayContents?: SurveyQuestionResultDisplayContent[];
};

function emptySurveyResults(
    accessLevel: SurveyResultsAccessLevel,
): SurveyAggregateResults {
    return {
        hasSurvey: false,
        accessLevel,
        suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        suppressedRows: [],
    };
}

export async function fetchSurveyAggregatedResults({
    db,
    checkpointViewSnapshotId,
    ...request
}: SurveyAggregateRead & {
    db: PostgresJsDatabase;
    checkpointViewSnapshotId: number | undefined;
}): Promise<SurveyAggregateResults> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const {
                conversationId,
                conversationType,
                prioritizationType,
                isClosed,
            } = await getConversationAccessContextBySlugId({
                db: tx,
                conversationSlugId: request.conversationSlugId,
            });
            if (conversationType !== "prioritizing")
                return await readMappingSurveyResults({
                    ...request,
                    db: tx,
                    conversationId,
                    target: polisResultTarget({
                        isClosed,
                        checkpointViewSnapshotId,
                    }),
                });

            const { accessLevel } = request;
            if (prioritizationType === "comparisons") {
                const report = await readComparisonSurveyResults({
                    ...request,
                    db: tx,
                    conversationId,
                    rankingStatsSnapshotId: checkpointViewSnapshotId,
                });
                return report?.results ?? emptySurveyResults(accessLevel);
            }
            const context = await loadSurveyResultsContext({
                db: tx,
                conversationId,
                conversationType,
            });
            if (!context.activeSurveyConfig)
                return emptySurveyResults(accessLevel);
            const aggregate = buildSurveyAggregateResultRows({
                context,
                includeFullRows: accessLevel === "owner",
            });
            return {
                hasSurvey: true,
                accessLevel,
                suppressionThreshold: PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
                suppressedRows: aggregate.suppressedRows,
                fullRows:
                    accessLevel === "owner" &&
                    aggregate.hasPublicAggregateSuppressionEnabled
                        ? aggregate.fullRows
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readComparisonSurveyResults({
    db,
    conversationId,
    conversationSlugId,
    displayLanguage,
    accessLevel,
    rankingStatsSnapshotId,
}: Omit<SurveyAggregateRead, "analysisView"> & {
    db: PostgresTransaction;
    conversationId: number;
    rankingStatsSnapshotId?: number;
}): Promise<
    { snapshotId: number; results: SurveyAggregateResults } | undefined
> {
    const publication =
        rankingStatsSnapshotId === undefined
            ? await readServedComparisonSnapshot({ db, conversationId })
            : await readComparisonCheckpointSnapshot({
                  db,
                  conversationId,
                  rankingStatsSnapshotId,
              });
    if (!publication?.surveyCaptured) return undefined;
    const snapshotId = publication.id;
    const comparisonFrame = {
        rankingStatsSnapshotId: snapshotId,
        counters: comparisonCounters(publication),
    };
    const snapshot = (
        await db
            .select()
            .from(surveyAggregateSnapshotTable)
            .where(
                eq(
                    surveyAggregateSnapshotTable.rankingStatsSnapshotId,
                    snapshotId,
                ),
            )
    ).at(0);
    if (!snapshot)
        return {
            snapshotId,
            results: { ...emptySurveyResults(accessLevel), comparisonFrame },
        };
    const rows = await fetchSurveyAggregateRowsFromSnapshot({
        db,
        suppressionThreshold: snapshot.suppressionThreshold,
        conversationId,
        conversationSlugId,
        displayLanguage,
        surveyAggregateSnapshotId: snapshot.id,
        overallSurveyAggregateSnapshotId: snapshot.id,
        selectedCandidateId: undefined,
        legacyGroups: undefined,
        useSystemDescriptions: false,
    });
    return {
        snapshotId,
        results: {
            comparisonFrame,
            accessLevel,
            hasSurvey: true,
            suppressionThreshold: snapshot.suppressionThreshold,
            questionDisplayContents: rows.questionDisplayContents,
            suppressedRows: rows.suppressedRows,
            fullRows:
                accessLevel === "owner" &&
                rows.hasPublicAggregateSuppressionEnabled
                    ? rows.fullRows
                    : undefined,
        },
    };
}

export async function readMappingSurveyResults({
    db,
    conversationId,
    conversationSlugId,
    target,
    analysisView,
    accessLevel,
    displayLanguage,
}: SurveyAggregateRead & {
    db: PostgresTransaction;
    conversationId: number;
    target: PolisResultTarget;
}): Promise<SurveyAggregateResults> {
    const hasCurrentSurvey = await hasConfiguredSurvey({ db, conversationId });
    if (
        !hasCurrentSurvey &&
        target.kind === "current" &&
        target.isClosed === false
    )
        return emptySurveyResults(accessLevel);

    const { surveySource, candidate } = await getOpinionGroupAnalysisSelection({
        db,
        conversationId,
        target,
        analysisView,
        displayLanguage,
    });
    if (
        !surveySource ||
        (!hasCurrentSurvey && !surveySource.canUseRetiredSurvey)
    ) {
        return emptySurveyResults(accessLevel);
    }
    const snapshot = await getPolisSurveyAggregateSnapshot({
        db,
        candidate,
        surveySource,
    });
    if (snapshot === undefined) return emptySurveyResults(accessLevel);

    const aggregateRows = await fetchSurveyAggregateRowsFromSnapshot({
        db,
        suppressionThreshold: snapshot.suppressionThreshold,
        conversationId,
        conversationSlugId,
        surveyAggregateSnapshotId: snapshot.id,
        overallSurveyAggregateSnapshotId: snapshot.overallId,
        legacyGroups: snapshot.legacyGroups,
        selectedCandidateId:
            snapshot.source.kind === "polis_frame"
                ? snapshot.source.candidateId
                : undefined,
        displayLanguage,
        useSystemDescriptions: candidate?.useSystemDescriptions ?? false,
    });

    // Historical frames may still point at an empty snapshot from a retired
    // text-only survey. A saved choice report still has aggregate rows.
    if (!hasCurrentSurvey && aggregateRows.suppressedRows.length === 0)
        return emptySurveyResults(accessLevel);

    return {
        hasSurvey: true,
        accessLevel,
        suppressionThreshold: snapshot.suppressionThreshold,
        source: snapshot.source,
        questionDisplayContents: aggregateRows.questionDisplayContents,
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

async function saveActivityAnswer({
    db,
    userId,
    conversation,
    surveyState,
    question,
    change,
    now,
}: {
    db: PostgresTransaction;
    userId: string;
    conversation: SurveyAnalysisRefreshContext;
    surveyState: SurveyParticipantState;
    question: ActiveSurveyQuestionRecord;
    change: AnswerChange;
    now: Date;
}) {
    const wasEligible = surveyAllowsExistingParticipation(surveyState);
    const { savedAnswer, savedResponse } = await saveChangedAnswer({
        db,
        owner: { conversationId: conversation.conversationId },
        userId,
        question,
        change,
        now,
    });
    surveyState.response = savedResponse;
    if (savedAnswer)
        surveyState.answersByQuestionId.set(question.id, savedAnswer);
    else surveyState.answersByQuestionId.delete(question.id);
    const complete = deriveWalkthroughStatus({
        activity: surveyState,
        project: undefined,
    }).surveyGate.canParticipate;
    if (complete) savedResponse.withdrawnAt = null;
    await queueConversationSurveyUpdatedEvent({
        db,
        conversationSlugId: conversation.slugId,
        configChanged: false,
    });
    const refresh =
        change.kind === "edit_text" && (wasEligible || !complete)
            ? conversation.conversationType === "polis"
            : wasEligible || surveyAllowsExistingParticipation(surveyState);
    return {
        savedResponse,
        complete,
        analysisRefreshScheduled:
            refresh &&
            (await scheduleConversationAnalysisForParticipantSurveyTransition({
                db,
                conversation,
                participantId: userId,
            })),
    };
}

export async function saveSurveyAnswer({
    db: database,
    conversationSlugId,
    questionSlugId: requestedQuestionSlugId,
    projectQuestionIdFormat,
    expectedQuestionSemanticVersion,
    knownSurveyRevision,
    reviewToken,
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
    projectQuestionIdFormat?: "uuid";
    expectedQuestionSemanticVersion: number;
    knownSurveyRevision: SurveyFormSnapshot["currentRevision"];
    reviewToken?: string;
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
        action: "survey",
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
        await requireParticipationAllowed({
            db: tx,
            conversationId: conversation.conversationId,
            userId: participantId,
            action: "survey",
        });
        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId,
            scopedRevision:
                projectQuestionIdFormat === "uuid" ||
                typeof knownSurveyRevision !== "number",
        });
        const project = walkthrough.project;
        const currentRevision = walkthrough.formVersion.currentRevision;
        const sameRevision =
            typeof knownSurveyRevision === "number"
                ? knownSurveyRevision === legacySurveyRevision(currentRevision)
                : isDeepStrictEqual(knownSurveyRevision, currentRevision);
        if (!sameRevision) throw httpErrors.conflict("Survey changed");
        const projectQuestion = project?.questions.find((question) =>
            projectQuestionIdFormat === "uuid"
                ? question.question.slugId === requestedQuestionSlugId
                : question.questionSlugId === requestedQuestionSlugId,
        );
        const questionSlugId =
            projectQuestion?.questionSlugId ?? requestedQuestionSlugId;
        const loadedSurveyState = walkthrough.activity;
        const previousStatus = deriveWalkthroughStatus(walkthrough);
        const activeSurveyConfig = loadedSurveyState.activeSurveyConfig;
        const storedQuestion = activeSurveyConfig?.questions.find(
            (question) => question.slugId === questionSlugId,
        );
        async function recoverChangedSurvey() {
            const previousRecovery = reviewedRecovery({
                recovery: walkthrough.recoveryFor(loadedSurveyState),
                userId: participantId,
            });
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

        if (reviewToken === undefined) {
            const existing = await tx
                .select({ id: surveyResponseTable.id })
                .from(surveyResponseTable)
                .where(
                    and(
                        eq(surveyResponseTable.participantId, participantId),
                        or(
                            eq(
                                surveyResponseTable.conversationId,
                                conversation.conversationId,
                            ),
                            project
                                ? eq(
                                      surveyResponseTable.projectId,
                                      project.projectId,
                                  )
                                : undefined,
                        ),
                    ),
                )
                .limit(1);
            if (existing.length)
                throw httpErrors.conflict(
                    "Review survey answers before saving",
                );
        } else {
            const current = walkthrough.recoveryFor(loadedSurveyState);
            if (
                current.kind !== "survey" ||
                reviewToken !==
                    surveyReviewToken({
                        form: current.form,
                        userId: participantId,
                    })
            ) {
                throw httpErrors.conflict("Survey answers changed");
            }
        }
        const question = projectQuestion?.question ?? storedQuestion;
        if (
            question?.currentSemanticVersion !== expectedQuestionSemanticVersion
        ) {
            return await recoverChangedSurvey();
        }
        const submission =
            answer && question.constraints.geography?.resolved
                ? await resolveGeographicAnswer({
                      db: tx,
                      question,
                      answer,
                      project: !!projectQuestion,
                      now,
                  })
                : answer;
        if (
            submission !== null &&
            !validateSurveyAnswer({ question, answer: submission })
        ) {
            throw httpErrors.badRequest("Invalid survey answer payload");
        }

        const change = planSurveyAnswer({
            question,
            previous: projectQuestion
                ? projectQuestion.answer
                : loadedSurveyState.answersByQuestionId.get(question.id),
            submission,
        });
        const hadResponse = projectQuestion
            ? project?.questions.some((q) => q.answer !== undefined)
            : loadedSurveyState.response !== undefined;
        let analysisRefreshScheduled = false;
        let refreshes: ProjectSurveyRefreshes | undefined;
        if (change.kind !== "unchanged") {
            const write = { db: tx, userId: participantId, change, now };
            const saved =
                project && projectQuestion
                    ? await saveParticipantProjectAnswer({
                          ...write,
                          project,
                          question: projectQuestion,
                      })
                    : await saveActivityAnswer({
                          ...write,
                          conversation,
                          surveyState: loadedSurveyState,
                          question,
                      });
            if ("refreshes" in saved) refreshes = saved.refreshes;
            else analysisRefreshScheduled = saved.analysisRefreshScheduled;
            if (saved.complete && saved.savedResponse.completedAt === null)
                await tx
                    .update(surveyResponseTable)
                    .set({ completedAt: now, withdrawnAt: null })
                    .where(eq(surveyResponseTable.id, saved.savedResponse.id));
        }
        const recovery = reviewedRecovery({
            recovery: walkthrough.recoveryFor(loadedSurveyState),
            userId: participantId,
        });
        if (recovery.kind !== "survey")
            throw new Error("Missing survey after answer");
        const status = walkthroughStatus(recovery);
        return {
            analysisRefreshScheduled,
            refreshes,
            response: {
                success: true,
                surveyConfigId: recovery.form.surveyConfigId,
                currentRevision: recovery.form.currentRevision,
                reviewToken: recovery.form.reviewToken,
                savedQuestion: savedFormQuestion({ recovery, questionSlugId }),
                ...status,
                justCompleted:
                    !previousStatus.surveyGate.canParticipate &&
                    status.surveyGate.canParticipate,
                participationStatus: await getSurveyWriteParticipationStatus({
                    db: tx,
                    status,
                    participantId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                }),
                recovery: hadResponse ? undefined : recovery,
            } satisfies SurveyAnswerSaveResponse,
        };
    });

    const { analysisRefreshScheduled } = surveyTransition;
    if ("refreshes" in surveyTransition)
        await wakeProjectSurveyAnalysis({
            valkey,
            refreshes: surveyTransition.refreshes,
        });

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
    review,
    didWrite,
    now,
    valkey,
    skipEmailUpdateConsent,
    getEmailUpdateOnboardingAction,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    expectedForm?: SurveyResponseWithdrawRequest["expectedForm"];
    projectId?: number;
    review?: z.infer<typeof Dto.participantSurveyWithdrawal>;
    userAgent?: string;
    currentDisplayLanguage?: SupportedDisplayLanguageCodes;
    didWrite: string;
    now: Date;
    valkey?: Valkey;
    skipEmailUpdateConsent: boolean;
    getEmailUpdateOnboardingAction: GetSurveyEmailUpdateAction;
}): Promise<SurveyResponseWithdrawResponse> {
    const db = getPrimaryDatabase(database);
    const metadata = await getConversationAccessContextBySlugId({
        db,
        conversationSlugId,
    });
    const conversation = buildSurveyAnalysisRefreshContext(metadata);

    const surveyTransition = await db.transaction(async (tx) => {
        const owner = await lockGatheringIdentity({
            tx,
            didWrite,
            forUpdate: true,
        });
        if (!owner) throw httpErrors.unauthorized("Survey owner unavailable");
        const { userId } = owner;
        await lockSurveyParticipantWrite({
            db: tx,
            conversationId: conversation.conversationId,
            participantId: userId,
            expectedParticipationMode: metadata.participationMode,
            allowClosed: true,
        });
        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId: userId,
            scopedRevision:
                review !== undefined ||
                typeof expectedForm?.currentRevision === "object",
        });
        const previousSurveyState = walkthrough.activity;
        const previousRecovery = reviewedRecovery({
            recovery: walkthrough.recoveryFor(previousSurveyState),
            userId,
        });
        const activeSurveyConfig = previousSurveyState.activeSurveyConfig;
        if (
            review &&
            (previousRecovery.kind !== "survey" ||
                previousRecovery.form.reviewToken !== review.reviewToken ||
                !previousRecovery.form.questions.some(
                    (q) =>
                        q.scope === review.scope &&
                        (q.answeredQuestionSemanticVersion !== undefined ||
                            q.isStale),
                ))
        )
            throw httpErrors.conflict("Survey answers changed");
        if (
            expectedForm !== undefined &&
            (previousRecovery.kind !== "survey" ||
                expectedForm.surveyConfigId !==
                    previousRecovery.form.surveyConfigId ||
                (expectedForm.reviewToken !== undefined &&
                    expectedForm.reviewToken !==
                        previousRecovery.form.reviewToken) ||
                !isDeepStrictEqual(
                    expectedForm.currentRevision,
                    previousRecovery.form.currentRevision,
                ))
        )
            throw httpErrors.conflict("Survey changed before withdrawal");
        const previousStatus = walkthroughStatus(previousRecovery);
        if (projectId !== undefined || review?.scope === "project") {
            if (
                !walkthrough.project ||
                (projectId !== undefined &&
                    walkthrough.project.projectId !== projectId)
            )
                throw httpErrors.conflict("Project survey changed");
            const refreshes = await withdrawProjectAnswersInTransaction({
                db: tx,
                userId,
                projectId: walkthrough.project.projectId,
                now,
            });
            for (const q of walkthrough.project.questions) q.answer = undefined;
            const recovery = reviewedRecovery({
                recovery: walkthrough.recoveryFor(previousSurveyState),
                userId,
            });
            return {
                recovery,
                refreshes,
                analysisRefreshScheduled: false,
                participationStatus: await getSurveyWriteParticipationStatus({
                    db: tx,
                    status: walkthroughStatus(recovery),
                    participantId: userId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                }),
            };
        }
        const withdrawn = await withdrawOwnedSurveyResponse({
            db: tx,
            owner: { conversationId: conversation.conversationId },
            userId,
            now,
        });
        if (withdrawn) {
            await queueConversationSurveyUpdatedEvent({
                db: tx,
                conversationSlugId,
                configChanged: false,
            });
        }
        if (
            !withdrawn ||
            activeSurveyConfig === undefined ||
            previousSurveyState.response === undefined
        ) {
            return {
                recovery: previousRecovery,
                analysisRefreshScheduled: false,
                participationStatus: await getSurveyWriteParticipationStatus({
                    db: tx,
                    status: previousStatus,
                    participantId: userId,
                    conversationSlugId,
                    skipEmailUpdateConsent,
                    getEmailUpdateOnboardingAction,
                }),
            };
        }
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
        const recovery = reviewedRecovery({
            recovery: walkthrough.recoveryFor(nextSurveyState),
            userId,
        });
        const status = walkthroughStatus(recovery);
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
            surveyAllowsExistingParticipation(previousSurveyState)
                ? await scheduleConversationAnalysisForParticipantSurveyTransition(
                      {
                          db: tx,
                          conversation,
                          participantId: userId,
                      },
                  )
                : false;
        return {
            recovery,
            analysisRefreshScheduled,
            participationStatus: await getSurveyWriteParticipationStatus({
                db: tx,
                status,
                participantId: userId,
                conversationSlugId,
                skipEmailUpdateConsent,
                getEmailUpdateOnboardingAction,
            }),
        };
    });

    const { analysisRefreshScheduled, refreshes, ...surveyStatus } =
        surveyTransition;
    await wakeProjectSurveyAnalysis({ valkey, refreshes });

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

export async function readSurveyWithdrawalOutcome({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.participantSurveyWithdrawalOutcome>;
}) {
    if (request.expectedViewerId !== userId)
        throw httpErrors.conflict("Viewer changed");
    const primary = getPrimaryDatabase(db);
    const { conversationId, projectId } =
        await getConversationAccessContextBySlugId({
            db: primary,
            conversationSlugId: request.conversationSlugId,
        });
    const scope =
        request.target.scope === "activity"
            ? eq(surveyResponseTable.conversationId, conversationId)
            : and(
                  eq(surveyResponseTable.projectId, projectId),
                  exists(
                      primary
                          .select({ id: surveyAnswerTable.id })
                          .from(surveyAnswerTable)
                          .innerJoin(
                              surveyQuestionTable,
                              eq(
                                  surveyQuestionTable.id,
                                  surveyAnswerTable.surveyQuestionId,
                              ),
                          )
                          .where(
                              and(
                                  eq(
                                      surveyAnswerTable.surveyResponseId,
                                      surveyResponseTable.id,
                                  ),
                                  eq(
                                      surveyQuestionTable.projectQuestionId,
                                      request.target.questionId,
                                  ),
                              ),
                          ),
                  ),
              );
    const withdrawn = await primary
        .select({ id: surveyResponseTable.id })
        .from(surveyResponseTable)
        .where(
            and(
                scope,
                eq(surveyResponseTable.participantId, userId),
                isNotNull(surveyResponseTable.withdrawnAt),
                not(hasActiveSurveyAnswers(primary)),
            ),
        )
        .limit(1);
    return { withdrawn: withdrawn.length === 1 };
}

export async function prepareActivitySurveyLanguage({
    db,
    userId,
    conversationSlugId,
    surveyConfig,
    googleCloudCredentials,
}: {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
    surveyConfig: SurveyConfig | null;
    googleCloudCredentials?: GoogleCloudCredentials;
}) {
    if (!surveyConfig) return undefined;
    const primary = getPrimaryDatabase(db);
    const current = await primary.transaction(
        async (tx) => {
            const { access } = await loadSurveyActivity({
                db: tx,
                conversationSlugId,
                userId,
            });
            if (access !== "edit") throw httpErrors.conflict();
            return await readConversationTranslationPolicy({
                tx,
                conversationSlugId,
            });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    if (!current) throw httpErrors.notFound();
    const { dynamicTranslationEnabled } = current.policy;
    const metadata = await resolveSurveyBlockLanguageMetadata({
        db: primary,
        conversationId: current.conversationId,
        expectedContentId: current.contentId,
        surveyConfig,
        googleCloudCredentials,
        useGoogleLanguageDetection: dynamicTranslationEnabled,
    });
    return {
        metadata,
        contentId: current.contentId,
        dynamicTranslationEnabled,
    };
}

export type PreparedSurveyLanguage = Awaited<
    ReturnType<typeof prepareActivitySurveyLanguage>
>;

export async function saveActivitySurveyDefinition({
    db,
    conversationSlugId,
    conversationId,
    surveyConfig,
    now,
    preparedLanguage,
    expectedVersion,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    conversationId: number;
    surveyConfig: SurveyConfig | null;
    now: Date;
    preparedLanguage: PreparedSurveyLanguage;
    expectedVersion?: string;
}) {
    const current = surveyConfig
        ? await readConversationTranslationPolicy({
              tx: db,
              conversationSlugId,
          })
        : undefined;
    const policy = current?.policy;
    if (
        preparedLanguage &&
        (preparedLanguage.contentId !== current?.contentId ||
            preparedLanguage.dynamicTranslationEnabled !==
                policy?.dynamicTranslationEnabled)
    )
        throw httpErrors.conflict("Activity language settings changed");
    const scope = { db, conversationSlugId, conversationId };
    const effect = await setSurveyConfigForConversation({
        ...scope,
        expectedVersion,
        surveyConfig,
        now,
        sourceLanguageMetadata: preparedLanguage?.metadata,
    });
    const workIds: number[] = [];
    if (
        policy?.dynamicTranslationEnabled &&
        policy.effectiveTargetLanguageCodes.length
    ) {
        const surveySources = effect.currentQuestionSources.length
            ? effect.currentQuestionSources
            : await fetchCurrentSurveyQuestionSources(scope);
        for (const targetLanguageCode of policy.effectiveTargetLanguageCodes) {
            workIds.push(
                ...(await scheduleSurveyTranslations({
                    db,
                    surveySources,
                    targetLanguageCode,
                    now,
                    log,
                })),
            );
        }
    }
    return { effect, workIds };
}

export async function saveSurveyConfigByAuthor({
    db,
    conversationSlugId,
    userId,
    surveyConfig,
    now,
    googleCloudCredentials,
    valkey,
    expectedQvSurvey,
    expectedVersion,
    enqueueTranslationWork,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
    surveyConfig: SurveyConfig | null;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    valkey?: Valkey;
    expectedQvSurvey?: SurveyConfig | null;
    expectedVersion?: string;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}) {
    if (surveyConfig && !surveyConfig.questions.length)
        throw httpErrors.badRequest("An active survey needs a question");
    const primary = getPrimaryDatabase(db);
    const preparedLanguage = await prepareActivitySurveyLanguage({
        db: primary,
        userId,
        conversationSlugId,
        surveyConfig,
        googleCloudCredentials,
    });
    const surveyConfigUpdate = await primary.transaction(async (tx) => {
        const conversation = await lockConversationForSurveyEdit({
            db: tx,
            conversationSlugId,
            userId,
            expectedQvSurvey,
        });
        const { effect, workIds } = await saveActivitySurveyDefinition({
            db: tx,
            expectedVersion,
            conversationSlugId,
            conversationId: conversation.conversationId,
            surveyConfig,
            now,
            preparedLanguage,
        });

        const walkthrough = await loadWalkthrough({
            db: tx,
            conversationId: conversation.conversationId,
            participantId: userId,
        });
        if (surveyConfig && !walkthrough.activity.activeSurveyConfig) {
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
            needsSurveyPublication({ conversation, effect }) &&
            (await scheduleConversationAnalysisForSurveyChange({
                db: tx,
                conversation,
            }));

        return {
            conversation,
            workIds,
            analysisRefreshScheduled,
            currentRevision: walkthrough.revision.activityRevision,
            surveyGate: deriveWalkthroughStatus(walkthrough).surveyGate,
        };
    });

    await wakeTranslationWorker({
        workIds: surveyConfigUpdate.workIds,
        enqueueTranslationWork,
    });
    if (surveyConfigUpdate.analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: surveyConfigUpdate.conversation,
            valkey,
        });
    }

    return {
        currentRevision: surveyConfigUpdate.currentRevision,
        surveyGate: surveyConfigUpdate.surveyGate,
    };
}

export async function savePublishedQvSurvey({
    db,
    conversationSlugId,
    userId,
    surveyConfig,
    expectedSurveyConfig,
    now,
    googleCloudCredentials,
    valkey,
    enqueueTranslationWork,
}: z.infer<typeof Dto.savePublishedQvSurvey> & {
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    valkey?: Valkey;
}) {
    const primary = getPrimaryDatabase(db);
    await requireConversationCapabilityBySlug({
        db: primary,
        conversationSlugId,
        userId,
        capability: "conversation_edit",
    });
    await saveSurveyConfigByAuthor({
        db: primary,
        conversationSlugId,
        userId,
        expectedQvSurvey: expectedSurveyConfig,
        surveyConfig,
        googleCloudCredentials,
        enqueueTranslationWork,
        now,
        valkey,
    });
    return { success: true } as const;
}
