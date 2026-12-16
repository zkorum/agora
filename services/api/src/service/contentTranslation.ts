import { isDeepStrictEqual } from "node:util";
import { httpErrors } from "@fastify/sensible";
import {
    currentOpinionSourceCondition,
    currentRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    inArray,
    isNotNull,
    isNull,
    ne,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { UpdateByScore, type Script } from "@valkey/valkey-glide";
import type { BaseLogger } from "pino";
import {
    contentTranslationWorkTable,
    conversationViewSnapshotTable,
    analysisSnapshotOpinionTable,
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    opinionContentTable,
    opinionContentTranslationTable,
    opinionModerationTable,
    opinionTable,
    projectContentTable,
    projectContentTranslationTable,
    projectSurveyQuestionTranslationTable,
    projectSurveyRevisionTable,
    projectTable,
    rankingItemContentTable,
    rankingItemContentTranslationTable,
    rankingItemTable,
    rankingConversationStatsCheckpointTable,
    rankingConversationStatsItemTable,
    rankingConversationStatsSnapshotTable,
    conversationAnalysisCloseTable,
    qvCalculationStateTable,
    qvCalculationTable,
    qvInputItemTable,
    qvInputSnapshotTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    buildContentTranslationQueueScore,
    CONTENT_TRANSLATION_QUEUE_PRIORITIES,
    type ContentTranslationQueuePriority,
    enqueueContentTranslationWork,
} from "@/shared-backend/contentTranslationQueue.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import { translationWorkConflictTarget } from "@/shared-backend/contentTranslationWork.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import type {
    LanguageDetectionProvider,
    ContentTranslationSubject,
    LocalizedConversationContent,
    LocalizedOpinionContent,
    LocalizedProjectContent,
    LocalizedRankingItemContent,
} from "@/shared/types/zod.js";
import type {
    SupportedDisplayLanguageCodes,
    SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import {
    buildLocalizedConversationContent,
    buildLocalizedRankingItemContent,
    buildTranslationMetadata,
    type ConversationTranslationSource,
    shouldQueueTranslationWork,
    toMissingContentTranslationStatus,
} from "./contentTranslationContent.js";
import type { ContentTranslationRequestMode } from "./contentTranslationContent.js";
import type { MissingContentTranslationStatus } from "./contentTranslationContent.js";
import {
    buildSurveyQuestionResponses,
    getSurveyQuestionOptionContentIds,
} from "./surveyQuestionTranslation.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    sourceLanguageToDisplayLanguage,
    shouldTranslateContent,
    type TranslationTargetLanguagePolicy,
} from "./translationLanguageSetting.js";
import { getProjectLanguageSettings } from "./projectAccess.js";
import type { ProjectSurvey } from "@/shared/projectSurvey.js";
import { projectTranslationRevision } from "./readingTranslation.js";
import { gatheringTranslationBatches } from "./gatheringTranslationSources.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import {
    qvInputItemMatchesSourceVersion,
    currentQvCalculationCondition,
    servedQvCalculation,
    servedQvCalculationCondition,
} from "./qvQueries.js";

type BeforeQueue = (input: TranslationWorkInput) => Promise<void> | "recheck";

interface ReaderChecks {
    beforeQueueTranslationWork: BeforeQueue;
    checkProjectRevision: (source: ProjectContentSource) => void;
}

// Legacy reads can also request generation. After external verification, run
// the same authorized read again and admit only the exact work it identified.
export async function withReaderAdmission<T>({
    admit,
    read,
}: {
    admit: () => Promise<void>;
    read: (checks: ReaderChecks) => Promise<T>;
}): Promise<T> {
    let requested: TranslationWorkInput | undefined;
    let initialProject: ProjectContentSource | undefined;
    const result = await read({
        checkProjectRevision(source) {
            initialProject = source;
        },
        beforeQueueTranslationWork(input) {
            requested = input;
            return "recheck";
        },
    });
    if (!requested) return result;
    await admit();
    return await read({
        checkProjectRevision(source) {
            if (
                !initialProject ||
                projectTranslationRevision(initialProject) !==
                    projectTranslationRevision(source)
            ) {
                throw httpErrors.conflict("Project text changed");
            }
        },
        beforeQueueTranslationWork(input) {
            if (!isDeepStrictEqual(input, requested))
                throw httpErrors.conflict("Translation source changed");
            return Promise.resolve();
        },
    });
}

interface RequestContentTranslationParams {
    db: PostgresDatabase;
    valkey: Valkey | undefined;
    queueScript: Script;
    subject: Exclude<
        ContentTranslationSubject,
        { kind: "gathering_field" | "gathering_response" }
    >;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    requestMode: ContentTranslationRequestMode;
    requesterIsSiteModerator: boolean;
    now: Date;
    log: Pick<BaseLogger, "info" | "error">;
    beforeQueueTranslationWork: BeforeQueue;
    checkProjectRevision?: ReaderChecks["checkProjectRevision"];
}

interface RequestConversationContentTranslationParams extends Omit<
    RequestContentTranslationParams,
    "subject" | "requesterIsSiteModerator"
> {
    conversationSlugId: string;
    sourceVersion?: string;
}

interface RequestProjectContentTranslationParams extends Omit<
    RequestContentTranslationParams,
    "subject" | "requesterIsSiteModerator"
> {
    projectSlug: string;
    sourceVersion?: string;
}

interface RequestSurveyQuestionContentTranslationParams extends Omit<
    RequestContentTranslationParams,
    "subject" | "requesterIsSiteModerator"
> {
    conversationSlugId: string;
    questionSlugId: string;
}

interface ScheduleEagerKnownConversationContentTranslationParams {
    db: PostgresDatabase;
    conversationSource: ConversationContentSource;
    targetLanguagePolicy: TranslationTargetLanguagePolicy;
    surveySources: SurveyQuestionContentSource[];
    seedOpinionSources: OpinionContentSource[];
    // Arrays contain newly inserted versions in this transaction. Language
    // changes use "current_seeds" to check existing output and eligibility.
    rankingItemSources: RankingItemContentSource[] | "current_seeds";
    now: Date;
    log: Pick<BaseLogger, "info">;
}

export interface ConversationContentSource {
    conversationId: number;
    conversationSlugId: string;
    projectId: number;
    languageSettingsSource: "conversation_override" | "project_inherited";
    dynamicTranslationEnabled: boolean;
    contentId: number;
    publicId: string;
    title: string;
    body: string | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

interface ConversationContentTranslationData extends ConversationTranslationSource {
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}

export interface OpinionContentSource {
    conversationId: number;
    conversationSlugId: string;
    opinionSlugId: string;
    contentId: number;
    publicId: string;
    content: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

export interface SurveyQuestionOptionContentSource {
    optionSlugId: string;
    contentId: number;
    publicId: string;
    optionText: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

export interface SurveyQuestionContentSource {
    conversationId: number;
    conversationSlugId: string;
    questionSlugId: string;
    questionId: number;
    contentId: number;
    publicId: string;
    questionText: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
    options: SurveyQuestionOptionContentSource[];
}

export interface RankingItemContentSource {
    conversationId: number;
    conversationSlugId: string;
    itemSlugId: string;
    contentId: number;
    publicId: string;
    content: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

export interface ProjectContentSource {
    projectId: number;
    projectSlug: string;
    dynamicTranslationEnabled: boolean;
    contentId: number;
    publicId: string;
    title: string;
    subtitle: string | null;
    body: string | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

export type TranslationWorkInput =
    | {
          conversationId: null;
          sourceKind: "project_survey_question";
          projectId: number;
          projectSurveyRevision: number;
          projectSurveyQuestionId: string;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "gathering_field";
          gatheringFieldId: string;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "gathering_response";
          gatheringResponseContentId: number;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: null;
          sourceKind: "project";
          projectContentId: number;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "conversation";
          sourceContentId: number;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "opinion";
          sourceContentId: number;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "survey_question";
          surveyQuestionContentId: number;
          surveyQuestionOptionContentIds: number[];
          targetLanguageCode: SupportedDisplayLanguageCodes;
      }
    | {
          conversationId: number;
          sourceKind: "ranking_item";
          rankingItemContentId: number;
          targetLanguageCode: SupportedDisplayLanguageCodes;
      };

function getContentTranslationQueueMode(
    priority: ContentTranslationQueuePriority,
): "user_interactive" | "eager_visible" | "maintenance" {
    switch (priority) {
        case CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive:
            return "user_interactive";
        case CONTENT_TRANSLATION_QUEUE_PRIORITIES.eagerVisible:
            return "eager_visible";
        case CONTENT_TRANSLATION_QUEUE_PRIORITIES.maintenance:
            return "maintenance";
    }
}

function getTranslationWorkLogFields(input: TranslationWorkInput) {
    if (
        input.sourceKind === "project_survey_question" ||
        input.sourceKind === "gathering_field" ||
        input.sourceKind === "gathering_response"
    ) {
        return {
            conversationId: input.conversationId,
            sourceKind: input.sourceKind,
            targetLanguageCode: input.targetLanguageCode,
        };
    }
    if (input.sourceKind === "project") {
        return {
            conversationId: input.conversationId,
            sourceKind: input.sourceKind,
            projectContentId: input.projectContentId,
            targetLanguageCode: input.targetLanguageCode,
        };
    }
    if (input.sourceKind === "survey_question") {
        return {
            conversationId: input.conversationId,
            sourceKind: input.sourceKind,
            surveyQuestionContentId: input.surveyQuestionContentId,
            surveyQuestionOptionContentIds:
                input.surveyQuestionOptionContentIds,
            targetLanguageCode: input.targetLanguageCode,
        };
    }
    if (input.sourceKind === "ranking_item") {
        return {
            conversationId: input.conversationId,
            sourceKind: input.sourceKind,
            rankingItemContentId: input.rankingItemContentId,
            targetLanguageCode: input.targetLanguageCode,
        };
    }
    return {
        conversationId: input.conversationId,
        sourceKind: input.sourceKind,
        sourceContentId: input.sourceContentId,
        targetLanguageCode: input.targetLanguageCode,
    };
}

function getTranslationWorkSourceWhere(input: TranslationWorkInput) {
    if (input.sourceKind === "project_survey_question") {
        return and(
            eq(contentTranslationWorkTable.projectId, input.projectId),
            eq(
                contentTranslationWorkTable.projectSurveyRevision,
                input.projectSurveyRevision,
            ),
            eq(
                contentTranslationWorkTable.projectSurveyQuestionId,
                input.projectSurveyQuestionId,
            ),
        );
    }
    if (input.sourceKind === "gathering_field") {
        return eq(
            contentTranslationWorkTable.gatheringFieldId,
            input.gatheringFieldId,
        );
    }
    if (input.sourceKind === "gathering_response") {
        return eq(
            contentTranslationWorkTable.gatheringResponseContentId,
            input.gatheringResponseContentId,
        );
    }
    if (input.sourceKind === "project") {
        return eq(
            contentTranslationWorkTable.projectContentId,
            input.projectContentId,
        );
    }
    if (input.sourceKind === "conversation") {
        return eq(
            contentTranslationWorkTable.conversationContentId,
            input.sourceContentId,
        );
    }
    if (input.sourceKind === "opinion") {
        return eq(
            contentTranslationWorkTable.opinionContentId,
            input.sourceContentId,
        );
    }
    if (input.sourceKind === "ranking_item") {
        return eq(
            contentTranslationWorkTable.rankingItemContentId,
            input.rankingItemContentId,
        );
    }
    return and(
        eq(
            contentTranslationWorkTable.surveyQuestionContentId,
            input.surveyQuestionContentId,
        ),
        eq(
            contentTranslationWorkTable.surveyQuestionOptionContentIds,
            input.surveyQuestionOptionContentIds,
        ),
    );
}

function translationWorkWhere(input: TranslationWorkInput) {
    return and(
        eq(contentTranslationWorkTable.sourceKind, input.sourceKind),
        getTranslationWorkSourceWhere(input),
        eq(
            contentTranslationWorkTable.displayLanguageCode,
            input.targetLanguageCode,
        ),
    );
}

async function fetchMissingContentTranslationStatus({
    db,
    input,
}: {
    db: PostgresDatabase;
    input: TranslationWorkInput;
}): Promise<MissingContentTranslationStatus | undefined> {
    const rows = await db
        .select({ status: contentTranslationWorkTable.status })
        .from(contentTranslationWorkTable)
        .where(translationWorkWhere(input))
        .limit(1);
    const row = rows.at(0);
    return row === undefined
        ? undefined
        : toMissingContentTranslationStatus(row.status);
}

interface PreparedTranslationWork {
    workId: number;
    shouldQueue: boolean;
}

// Only the reader that actually promotes pending work should lower its Valkey
// score after commit. A running job keeps its lease and needs no wakeup.
export async function promoteTranslationWork({
    db,
    work,
    priority,
}: {
    db: PostgresDatabase;
    work: { id: number; priorityRank: number };
    priority: ContentTranslationQueuePriority;
}): Promise<PreparedTranslationWork> {
    if (work.priorityRank <= priority)
        return { workId: work.id, shouldQueue: false };
    const promoted = await db
        .update(contentTranslationWorkTable)
        .set({ priorityRank: priority })
        .where(
            and(
                eq(contentTranslationWorkTable.id, work.id),
                inArray(contentTranslationWorkTable.status, [
                    "pending",
                    "running",
                ]),
                gt(contentTranslationWorkTable.priorityRank, priority),
            ),
        )
        .returning({ status: contentTranslationWorkTable.status });
    return {
        workId: work.id,
        shouldQueue: promoted.at(0)?.status === "pending",
    };
}

export async function joinTranslationInProgress({
    db,
    input,
}: {
    db: PostgresDatabase;
    input: TranslationWorkInput;
}): Promise<PreparedTranslationWork | undefined> {
    const rows = await db
        .select({
            id: contentTranslationWorkTable.id,
            priorityRank: contentTranslationWorkTable.priorityRank,
        })
        .from(contentTranslationWorkTable)
        .where(
            and(
                translationWorkWhere(input),
                inArray(contentTranslationWorkTable.status, [
                    "pending",
                    "running",
                ]),
            ),
        )
        .limit(1);
    const work = rows.at(0);
    if (!work) return undefined;
    return await promoteTranslationWork({
        db,
        work,
        priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
    });
}

async function resolveMissingContentTranslationStatus({
    db,
    input,
    translationExists,
    requestMode,
}: {
    db: PostgresDatabase;
    input: TranslationWorkInput;
    translationExists: boolean;
    requestMode: ContentTranslationRequestMode;
}): Promise<MissingContentTranslationStatus> {
    if (translationExists) {
        return "not_requested";
    }
    if (requestMode === "queue_if_missing") {
        return "pending";
    }
    return (
        (await fetchMissingContentTranslationStatus({ db, input })) ??
        "not_requested"
    );
}

function translationWorkInsertValues({
    input,
    now,
    priority,
}: {
    input: TranslationWorkInput;
    now: Date;
    priority: ContentTranslationQueuePriority;
}) {
    const shared =
        input.sourceKind === "project_survey_question" ? input : undefined;
    return {
        conversationId: input.conversationId,
        sourceKind: input.sourceKind,
        projectId: shared?.projectId,
        projectSurveyRevision: shared?.projectSurveyRevision,
        projectSurveyQuestionId: shared?.projectSurveyQuestionId,
        conversationContentId:
            input.sourceKind === "conversation" ? input.sourceContentId : null,
        projectContentId:
            input.sourceKind === "project" ? input.projectContentId : null,
        opinionContentId:
            input.sourceKind === "opinion" ? input.sourceContentId : null,
        surveyQuestionContentId:
            input.sourceKind === "survey_question"
                ? input.surveyQuestionContentId
                : null,
        surveyQuestionOptionContentIds:
            input.sourceKind === "survey_question"
                ? input.surveyQuestionOptionContentIds
                : null,
        rankingItemContentId:
            input.sourceKind === "ranking_item"
                ? input.rankingItemContentId
                : null,
        gatheringFieldId:
            input.sourceKind === "gathering_field"
                ? input.gatheringFieldId
                : null,
        gatheringResponseContentId:
            input.sourceKind === "gathering_response"
                ? input.gatheringResponseContentId
                : null,
        displayLanguageCode: input.targetLanguageCode,
        status: "pending" as const,
        priorityRank: priority,
        requestedAt: now,
        createdAt: now,
        updatedAt: now,
    };
}

const eagerBatchSize = 500;

/** Callers supply only missing or stale output for currently eligible sources.
 * Restart superseded completions and source rejections, never an active lease
 * or a provider failure still subject to the worker's retry policy.
 */
export async function createEagerTranslationWorkBatch({
    db,
    inputs,
    now,
}: {
    db: PostgresDatabase;
    inputs: TranslationWorkInput[];
    now: Date;
}): Promise<number[]> {
    const workIds: number[] = [];
    const work = contentTranslationWorkTable;
    const priority = CONTENT_TRANSLATION_QUEUE_PRIORITIES.eagerVisible;
    const groups = new Map<
        TranslationWorkInput["sourceKind"],
        TranslationWorkInput[]
    >();
    for (const input of inputs) {
        const group = groups.get(input.sourceKind) ?? [];
        group.push(input);
        groups.set(input.sourceKind, group);
    }
    // Bound PostgreSQL bind parameters independently of conversation size.
    for (const [kind, group] of groups) {
        for (let offset = 0; offset < group.length; offset += eagerBatchSize) {
            const queued = await db
                .insert(work)
                .values(
                    group.slice(offset, offset + eagerBatchSize).map((input) =>
                        translationWorkInsertValues({
                            input,
                            now,
                            priority,
                        }),
                    ),
                )
                .onConflictDoUpdate({
                    ...translationWorkConflictTarget(kind),
                    set: {
                        status: "pending",
                        priorityRank: priority,
                        attemptCount: 0,
                        lastErrorCode: null,
                        lastErrorMessage: null,
                        completedAt: null,
                        failedAt: null,
                        requestedAt: now,
                        updatedAt: now,
                    },
                    setWhere: or(
                        eq(work.status, "completed"),
                        and(
                            eq(work.status, "pending"),
                            gt(work.priorityRank, priority),
                        ),
                        and(
                            eq(work.status, "failed"),
                            inArray(work.lastErrorCode, [
                                "missing_source",
                                "ineligible_source",
                            ]),
                        ),
                    ),
                })
                .returning({ id: work.id });
            workIds.push(...queued.map(({ id }) => id));
        }
    }
    return workIds;
}

export async function prepareContentTranslationWork({
    db,
    input,
    translationExists,
    now,
    priority,
    log,
}: {
    db: PostgresDatabase;
    input: TranslationWorkInput;
    translationExists: boolean;
    now: Date;
    priority: ContentTranslationQueuePriority;
    log: Pick<BaseLogger, "info">;
}): Promise<PreparedTranslationWork> {
    return await db.transaction(async (tx) => {
        const insertValues = translationWorkInsertValues({
            input,
            now,
            priority,
        });
        const insertedRows = await tx
            .insert(contentTranslationWorkTable)
            .values(insertValues)
            .onConflictDoNothing()
            .returning({ id: contentTranslationWorkTable.id });
        const inserted = insertedRows.at(0);

        if (inserted !== undefined) {
            log.info(
                {
                    workId: inserted.id,
                    ...getTranslationWorkLogFields(input),
                    priorityRank: priority,
                    queueMode: getContentTranslationQueueMode(priority),
                },
                "[ContentTranslation] Created translation work row",
            );
            return { workId: inserted.id, shouldQueue: true };
        }

        const existingRows = await tx
            .select({
                id: contentTranslationWorkTable.id,
                status: contentTranslationWorkTable.status,
                priorityRank: contentTranslationWorkTable.priorityRank,
            })
            .from(contentTranslationWorkTable)
            .where(translationWorkWhere(input))
            .limit(1)
            .for("update");
        const existing = existingRows.at(0);
        if (existing === undefined) {
            throw new Error("Failed to load content translation work row");
        }

        // Another reader may have created or claimed the work during admission.
        if (existing.status === "pending" || existing.status === "running")
            return await promoteTranslationWork({
                db: tx,
                work: existing,
                priority,
            });

        const completedTranslationExists =
            existing.status === "completed" && translationExists;
        const nextPriorityRank = Math.min(existing.priorityRank, priority);
        await tx
            .update(contentTranslationWorkTable)
            .set({
                status: completedTranslationExists ? "completed" : "pending",
                priorityRank: nextPriorityRank,
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
                lastErrorCode: null,
                lastErrorMessage: null,
                requestedAt: now,
                completedAt: completedTranslationExists ? now : null,
                failedAt: null,
                updatedAt: now,
            })
            .where(eq(contentTranslationWorkTable.id, existing.id));
        log.info(
            {
                workId: existing.id,
                ...getTranslationWorkLogFields(input),
                previousStatus: existing.status,
                previousPriorityRank: existing.priorityRank,
                nextPriorityRank,
                queueMode: getContentTranslationQueueMode(priority),
                translationExists,
                shouldQueue: !completedTranslationExists,
            },
            "[ContentTranslation] Reused translation work row",
        );
        return {
            workId: existing.id,
            shouldQueue: !completedTranslationExists,
        };
    });
}

async function completeProjectTranslationWork({
    db,
    projectContentId,
    languageCodes,
    now,
}: {
    db: PostgresDatabase;
    projectContentId: number;
    languageCodes: SupportedDisplayLanguageCodes[];
    now: Date;
}): Promise<void> {
    if (!languageCodes.length) return;
    await db
        .update(contentTranslationWorkTable)
        .set({
            status: "completed",
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            lastErrorCode: null,
            lastErrorMessage: null,
            completedAt: now,
            failedAt: null,
            updatedAt: now,
        })
        .where(
            and(
                eq(contentTranslationWorkTable.sourceKind, "project"),
                eq(
                    contentTranslationWorkTable.projectContentId,
                    projectContentId,
                ),
                inArray(
                    contentTranslationWorkTable.displayLanguageCode,
                    languageCodes,
                ),
                // A running worker owns the entire script pair and will
                // recheck the translation before publishing.
                inArray(contentTranslationWorkTable.status, [
                    "pending",
                    "failed",
                ]),
            ),
        );
}

async function queueTranslationWork({
    valkey,
    queueScript,
    workId,
    now,
    log,
    priority,
}: {
    valkey: Valkey | undefined;
    queueScript: Script;
    workId: number;
    now: Date;
    log: Pick<BaseLogger, "info" | "error">;
    priority: ContentTranslationQueuePriority;
}): Promise<void> {
    await enqueueContentTranslationWork({
        valkey,
        script: queueScript,
        workId,
        priority,
        enqueuedAtMs: now.getTime(),
        log,
    });
}

async function queueMissingTranslationWork({
    beforeQueueTranslationWork,
    db,
    valkey,
    queueScript,
    input,
    translationExists,
    now,
    log,
    priority,
}: {
    beforeQueueTranslationWork: BeforeQueue;
    db: PostgresDatabase;
    valkey: Valkey | undefined;
    queueScript: Script;
    input: TranslationWorkInput;
    translationExists: boolean;
    now: Date;
    log: Pick<BaseLogger, "info" | "error">;
    priority: ContentTranslationQueuePriority;
}): Promise<void> {
    let work = await joinTranslationInProgress({ db, input });
    if (!work) {
        if ((await beforeQueueTranslationWork(input)) === "recheck") return;
        work = await prepareContentTranslationWork({
            db,
            input,
            translationExists,
            now,
            priority,
            log,
        });
    }
    if (!work.shouldQueue) return;
    await queueTranslationWork({
        valkey,
        queueScript,
        workId: work.workId,
        now,
        log,
        priority,
    });
    log.info(
        {
            workId: work.workId,
            ...getTranslationWorkLogFields(input),
            priorityRank: priority,
            queueMode: getContentTranslationQueueMode(priority),
        },
        "[ContentTranslation] Queued translation work",
    );
}

export async function fetchConversationSource({
    db,
    conversationSlugId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
}) {
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            conversationType: conversationTable.conversationType,
            projectId: conversationTable.projectId,
            languageSettingsSource: conversationTable.languageSettingsSource,
            dynamicTranslationEnabled:
                conversationTable.dynamicTranslationEnabled,
            contentId: conversationContentTable.id,
            publicId: conversationContentTable.publicId,
            title: conversationContentTable.title,
            body: conversationContentTable.body,
            sourceLanguageCode: conversationContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                conversationContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                conversationContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                conversationContentTable.sourceLanguageConfidence,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
            ),
        )
        .limit(1);
    return rows.at(0) ?? undefined;
}

async function fetchOpinionSource({
    db,
    conversationSlugId,
    opinionSlugId,
    sourceVersion,
    requesterIsSiteModerator,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    opinionSlugId: string;
    sourceVersion: string;
    requesterIsSiteModerator: boolean;
}): Promise<(OpinionContentSource & { isHidden: boolean }) | undefined> {
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            opinionSlugId: opinionTable.slugId,
            contentId: opinionContentTable.id,
            publicId: opinionContentTable.publicId,
            content: opinionContentTable.content,
            sourceLanguageCode: opinionContentTable.sourceLanguageCode,
            sourceRawLanguageCode: opinionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: opinionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                opinionContentTable.sourceLanguageConfidence,
            isHidden: sql<boolean>`coalesce(${opinionModerationTable.moderationAction} = 'hide', false)`,
        })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .innerJoin(
            opinionContentTable,
            and(
                eq(opinionContentTable.opinionId, opinionTable.id),
                eq(opinionContentTable.publicId, sourceVersion),
            ),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                eq(opinionTable.slugId, opinionSlugId),
                currentOpinionSourceCondition(),
                or(
                    eq(opinionTable.currentContentId, opinionContentTable.id),
                    exists(
                        db
                            .select({ id: analysisSnapshotOpinionTable.id })
                            .from(analysisSnapshotOpinionTable)
                            .innerJoin(
                                conversationViewSnapshotTable,
                                eq(
                                    conversationViewSnapshotTable.analysisSnapshotId,
                                    analysisSnapshotOpinionTable.analysisSnapshotId,
                                ),
                            )
                            .where(
                                and(
                                    eq(
                                        analysisSnapshotOpinionTable.opinionContentId,
                                        opinionContentTable.id,
                                    ),
                                    eq(
                                        analysisSnapshotOpinionTable.opinionId,
                                        opinionTable.id,
                                    ),
                                    eq(
                                        conversationViewSnapshotTable.conversationId,
                                        conversationTable.id,
                                    ),
                                    isNotNull(
                                        conversationViewSnapshotTable.activatedAt,
                                    ),
                                ),
                            ),
                    ),
                ),
                requesterIsSiteModerator
                    ? undefined
                    : or(
                          isNull(opinionModerationTable.id),
                          ne(opinionModerationTable.moderationAction, "hide"),
                      ),
            ),
        )
        .limit(1);
    return rows.at(0) ?? undefined;
}

async function fetchSurveyQuestionSource({
    db,
    conversationSlugId,
    questionSlugId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    questionSlugId: string;
}): Promise<SurveyQuestionContentSource | undefined> {
    const questionRows = await db
        .select({
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            questionSlugId: surveyQuestionTable.slugId,
            questionId: surveyQuestionTable.id,
            contentId: surveyQuestionContentTable.id,
            publicId: surveyQuestionContentTable.publicId,
            questionText: surveyQuestionContentTable.questionText,
            sourceLanguageCode: surveyQuestionContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                surveyQuestionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                surveyQuestionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                surveyQuestionContentTable.sourceLanguageConfidence,
        })
        .from(surveyQuestionTable)
        .innerJoin(
            surveyConfigTable,
            and(
                eq(surveyConfigTable.id, surveyQuestionTable.surveyConfigId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, surveyQuestionTable.conversationId),
        )
        .innerJoin(
            surveyQuestionContentTable,
            eq(
                surveyQuestionContentTable.id,
                surveyQuestionTable.currentContentId,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                eq(surveyQuestionTable.slugId, questionSlugId),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        )
        .limit(1);
    const question = questionRows.at(0);
    if (question === undefined) {
        return undefined;
    }

    const options = await db
        .select({
            optionSlugId: surveyQuestionOptionTable.slugId,
            contentId: surveyQuestionOptionContentTable.id,
            publicId: surveyQuestionOptionContentTable.publicId,
            optionText: surveyQuestionOptionContentTable.optionText,
            sourceLanguageCode:
                surveyQuestionOptionContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                surveyQuestionOptionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                surveyQuestionOptionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                surveyQuestionOptionContentTable.sourceLanguageConfidence,
        })
        .from(surveyQuestionOptionTable)
        .innerJoin(
            surveyQuestionOptionContentTable,
            eq(
                surveyQuestionOptionContentTable.id,
                surveyQuestionOptionTable.currentContentId,
            ),
        )
        .where(
            and(
                eq(
                    surveyQuestionOptionTable.surveyQuestionId,
                    question.questionId,
                ),
                isNotNull(surveyQuestionOptionTable.currentContentId),
            ),
        )
        .orderBy(asc(surveyQuestionOptionTable.displayOrder));

    return { ...question, options };
}

async function fetchRankingItemSource({
    db,
    conversationSlugId,
    itemSlugId,
    sourceVersion,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    itemSlugId: string;
    sourceVersion: string;
}): Promise<RankingItemContentSource | undefined> {
    const rows = await db
        .select({
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            itemSlugId: rankingItemTable.slugId,
            contentId: rankingItemContentTable.id,
            publicId: rankingItemContentTable.publicId,
            content: rankingItemContentTable.content,
            sourceLanguageCode: rankingItemContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                rankingItemContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                rankingItemContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                rankingItemContentTable.sourceLanguageConfidence,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, rankingItemTable.conversationId),
        )
        .innerJoin(
            rankingItemContentTable,
            eq(rankingItemContentTable.rankingItemId, rankingItemTable.id),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(db),
                eq(rankingItemTable.slugId, itemSlugId),
                currentRankingItemSourceCondition(),
                eq(rankingItemContentTable.publicId, sourceVersion),
                or(
                    eq(
                        rankingItemTable.currentContentId,
                        rankingItemContentTable.id,
                    ),
                    exists(
                        db
                            .select({ id: servedQvCalculation.id })
                            .from(qvCalculationStateTable)
                            .innerJoin(
                                qvCalculationTable,
                                currentQvCalculationCondition(),
                            )
                            .leftJoin(
                                conversationAnalysisCloseTable,
                                currentAnalysisCloseCondition(),
                            )
                            .innerJoin(
                                servedQvCalculation,
                                servedQvCalculationCondition(),
                            )
                            .innerJoin(
                                qvInputSnapshotTable,
                                eq(
                                    qvInputSnapshotTable.id,
                                    servedQvCalculation.inputSnapshotId,
                                ),
                            )
                            .innerJoin(
                                qvInputItemTable,
                                eq(
                                    qvInputItemTable.snapshotId,
                                    qvInputSnapshotTable.id,
                                ),
                            )
                            .where(
                                and(
                                    eq(
                                        qvCalculationStateTable.conversationId,
                                        conversationTable.id,
                                    ),
                                    eq(conversationTable.isClosed, true),
                                    isNotNull(
                                        conversationTable.closedFinalizedAt,
                                    ),
                                    eq(
                                        qvInputItemTable.itemSlugId,
                                        rankingItemTable.slugId,
                                    ),
                                    qvInputItemMatchesSourceVersion(),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({
                                id: rankingConversationStatsItemTable.id,
                            })
                            .from(rankingConversationStatsItemTable)
                            .innerJoin(
                                rankingConversationStatsSnapshotTable,
                                eq(
                                    rankingConversationStatsSnapshotTable.id,
                                    rankingConversationStatsItemTable.statsSnapshotId,
                                ),
                            )
                            .where(
                                and(
                                    eq(
                                        rankingConversationStatsItemTable.rankingItemContentId,
                                        rankingItemContentTable.id,
                                    ),
                                    eq(
                                        rankingConversationStatsSnapshotTable.conversationId,
                                        conversationTable.id,
                                    ),
                                    isNull(
                                        rankingConversationStatsItemTable.deletedAt,
                                    ),
                                    isNull(
                                        rankingConversationStatsSnapshotTable.deletedAt,
                                    ),
                                    or(
                                        exists(
                                            db
                                                .select({
                                                    id: rankingConversationStatsCheckpointTable.id,
                                                })
                                                .from(
                                                    rankingConversationStatsCheckpointTable,
                                                )
                                                .where(
                                                    eq(
                                                        rankingConversationStatsCheckpointTable.statsSnapshotId,
                                                        rankingConversationStatsSnapshotTable.id,
                                                    ),
                                                ),
                                        ),
                                        sql`${rankingConversationStatsSnapshotTable.id} = (
                                            SELECT baseline.id
                                            FROM ranking_conversation_stats_snapshot baseline
                                            WHERE baseline.conversation_id = ${conversationTable.id}
                                              AND baseline.deleted_at IS NULL
                                            ORDER BY baseline.created_at, baseline.id
                                            LIMIT 1
                                        )`,
                                    ),
                                ),
                            ),
                    ),
                ),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    return row && { ...row, content: requireRankingItemDocument(row.content) };
}

export async function hasConversationTranslation({
    db,
    source,
    targetLanguageCode,
}: {
    db: PostgresDatabase;
    source: ConversationContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<boolean> {
    const rows = await db
        .select({
            sourceLanguageCode:
                conversationContentTranslationTable.sourceLanguageCode,
        })
        .from(conversationContentTranslationTable)
        .where(
            and(
                eq(
                    conversationContentTranslationTable.conversationContentId,
                    source.contentId,
                ),
                eq(
                    conversationContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    return (
        row !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: row.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
    );
}

async function hasRankingItemTranslation({
    db,
    source,
    targetLanguageCode,
}: {
    db: PostgresDatabase;
    source: RankingItemContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<boolean> {
    const rows = await db
        .select({
            sourceLanguageCode:
                rankingItemContentTranslationTable.sourceLanguageCode,
        })
        .from(rankingItemContentTranslationTable)
        .where(
            and(
                eq(
                    rankingItemContentTranslationTable.rankingItemContentId,
                    source.contentId,
                ),
                eq(
                    rankingItemContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    return (
        row !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: row.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
    );
}

async function hasOpinionTranslation({
    db,
    source,
    targetLanguageCode,
}: {
    db: PostgresDatabase;
    source: OpinionContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<boolean> {
    const rows = await db
        .select({
            sourceLanguageCode:
                opinionContentTranslationTable.sourceLanguageCode,
        })
        .from(opinionContentTranslationTable)
        .where(
            and(
                eq(
                    opinionContentTranslationTable.opinionContentId,
                    source.contentId,
                ),
                eq(
                    opinionContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    return (
        row !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: row.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
    );
}

function shouldTranslateSurveyQuestionSource({
    source,
    targetLanguageCode,
}: {
    source: SurveyQuestionContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): boolean {
    return (
        shouldTranslateContent({
            sourceLanguageCode: source.sourceLanguageCode,
            sourceRawLanguageCode: source.sourceRawLanguageCode,
            targetLanguageCode,
        }) ||
        source.options.some((option) =>
            shouldTranslateContent({
                sourceLanguageCode: option.sourceLanguageCode,
                sourceRawLanguageCode: option.sourceRawLanguageCode,
                targetLanguageCode,
            }),
        )
    );
}

async function fetchMaterializedConversationTargetLanguageCodes({
    db,
    conversationSlugId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
}): Promise<SupportedDisplayLanguageCodes[]> {
    const rows = await db
        .select({
            languageCode:
                conversationTranslationTargetLanguageTable.languageCode,
        })
        .from(conversationTranslationTargetLanguageTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTranslationTargetLanguageTable.conversationId,
                conversationTable.id,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.dynamicTranslationEnabled, true),
                isNull(conversationTranslationTargetLanguageTable.deletedAt),
            ),
        )
        .orderBy(asc(conversationTranslationTargetLanguageTable.id));

    return rows.map((row) => row.languageCode);
}

export async function resolveConversationTranslationTargetLanguagePolicy({
    db,
    source,
}: {
    db: PostgresDatabase;
    source: Pick<
        ConversationContentSource,
        | "conversationSlugId"
        | "projectId"
        | "languageSettingsSource"
        | "dynamicTranslationEnabled"
        | "sourceLanguageCode"
    >;
}): Promise<TranslationTargetLanguagePolicy> {
    if (source.languageSettingsSource === "project_inherited") {
        return getProjectTranslationTargetLanguagePolicy({
            languageSettings: await getProjectLanguageSettings({
                db,
                projectId: source.projectId,
            }),
        });
    }

    return overrideTargetPolicy({
        source,
        languages: await fetchMaterializedConversationTargetLanguageCodes({
            db,
            conversationSlugId: source.conversationSlugId,
        }),
    });
}

function overrideTargetPolicy({
    source,
    languages,
}: {
    source: Pick<
        ConversationContentSource,
        "dynamicTranslationEnabled" | "sourceLanguageCode"
    >;
    languages: SupportedDisplayLanguageCodes[];
}) {
    const materializedTargetLanguageCodes = Array.from(
        new Set(languages),
    ).slice(0, 3);
    const detectedTargetLanguageCode = sourceLanguageToDisplayLanguage({
        sourceLanguageCode: source.sourceLanguageCode,
    });
    return getConversationOverrideTranslationTargetLanguagePolicy({
        multilingualSettings: {
            dynamicTranslationEnabled: source.dynamicTranslationEnabled,
            additionalLanguageCodes: materializedTargetLanguageCodes.filter(
                (languageCode) => languageCode !== detectedTargetLanguageCode,
            ),
        },
        detectedTargetLanguageCode,
    });
}

// On a definition edit, prepare the union of eligible contexts. This union
// is only a work list: readers always apply their own activity/project policy.
export async function projectSurveyTranslationTargets({
    db,
    projectId,
}: {
    db: PostgresDatabase;
    projectId: number;
}) {
    const project = getProjectTranslationTargetLanguagePolicy({
        languageSettings: await getProjectLanguageSettings({ db, projectId }),
    });
    const targets = new Set(
        project.dynamicTranslationEnabled
            ? project.effectiveTargetLanguageCodes
            : [],
    );
    const language = conversationTranslationTargetLanguageTable;
    const rows = await db
        .select({
            id: conversationTable.id,
            sourceLanguageCode: conversationContentTable.sourceLanguageCode,
            dynamicTranslationEnabled:
                conversationTable.dynamicTranslationEnabled,
            languageCode: language.languageCode,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .leftJoin(
            language,
            and(
                eq(language.conversationId, conversationTable.id),
                isNull(language.deletedAt),
            ),
        )
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(
                    conversationTable.languageSettingsSource,
                    "conversation_override",
                ),
                eq(conversationTable.dynamicTranslationEnabled, true),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
            ),
        )
        .orderBy(asc(conversationTable.id), asc(language.id));
    const overrides = new Map<
        number,
        Parameters<typeof overrideTargetPolicy>[0]
    >();
    for (const row of rows) {
        const activity = overrides.get(row.id) ?? {
            source: row,
            languages: [],
        };
        if (row.languageCode !== null)
            activity.languages.push(row.languageCode);
        overrides.set(row.id, activity);
    }
    for (const activity of overrides.values()) {
        const policy = overrideTargetPolicy(activity);
        for (const code of policy.effectiveTargetLanguageCodes)
            targets.add(code);
    }
    return [...targets];
}

export async function scheduleProjectSurveyTranslations({
    db,
    projectId,
    current: saved,
    targetLanguageCodes,
    now,
}: {
    db: PostgresDatabase;
    projectId: number;
    current?: { revision: number; definition: ProjectSurvey };
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}) {
    if (!targetLanguageCodes.length) return [];
    const revisions = projectSurveyRevisionTable;
    const current =
        saved ??
        (
            await db
                .select({
                    revision: revisions.revision,
                    definition: revisions.definition,
                })
                .from(revisions)
                .where(eq(revisions.projectId, projectId))
                .orderBy(desc(revisions.revision))
                .limit(1)
        ).at(0);
    if (!current?.definition) return [];
    const output = projectSurveyQuestionTranslationTable;
    const translations = await db
        .select({
            questionId: output.questionId,
            language: output.displayLanguageCode,
        })
        .from(output)
        .where(
            and(
                eq(output.projectId, projectId),
                eq(output.revision, current.revision),
                inArray(output.displayLanguageCode, targetLanguageCodes),
                isNull(output.deletedAt),
            ),
        );
    const available = new Set(
        translations.map(
            ({ questionId, language }) => `${questionId}:${language}`,
        ),
    );
    return await createEagerTranslationWorkBatch({
        db,
        now,
        inputs: current.definition.questions.flatMap(({ id }) =>
            targetLanguageCodes
                .filter((code) => !available.has(`${id}:${code}`))
                .map(
                    (targetLanguageCode): TranslationWorkInput => ({
                        conversationId: null,
                        sourceKind: "project_survey_question",
                        projectId,
                        projectSurveyRevision: current.revision,
                        projectSurveyQuestionId: id,
                        targetLanguageCode,
                    }),
                ),
        ),
    });
}

export async function fetchProjectContentSource(
    params: { db: PostgresDatabase } & (
        | { projectSlug: string }
        | { projectId: number }
    ),
): Promise<ProjectContentSource | undefined> {
    const { db } = params;
    const rows = await db
        .select({
            projectId: projectTable.id,
            projectSlug: projectTable.slug,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            contentId: projectContentTable.id,
            publicId: projectContentTable.publicId,
            title: projectContentTable.title,
            subtitle: projectContentTable.subtitle,
            body: projectContentTable.body,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: projectContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                projectContentTable.sourceLanguageConfidence,
        })
        .from(projectTable)
        .innerJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .where(
            and(
                "projectId" in params
                    ? eq(projectTable.id, params.projectId)
                    : eq(projectTable.slug, params.projectSlug),
                isNull(projectTable.deletedAt),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .limit(1);
    return rows.at(0);
}

async function translatedProjectLanguages({
    db,
    source,
    targetLanguageCodes,
}: {
    db: PostgresDatabase;
    source: ProjectContentSource;
    targetLanguageCodes: SupportedDisplayLanguageCodes[];
}) {
    const rows = await db
        .select({
            languageCode: projectContentTranslationTable.displayLanguageCode,
            sourceLanguageCode:
                projectContentTranslationTable.sourceLanguageCode,
            sourceKind: projectContentTranslationTable.sourceKind,
        })
        .from(projectContentTranslationTable)
        .where(
            and(
                eq(
                    projectContentTranslationTable.projectContentId,
                    source.contentId,
                ),
                inArray(
                    projectContentTranslationTable.displayLanguageCode,
                    targetLanguageCodes,
                ),
                isNull(projectContentTranslationTable.deletedAt),
            ),
        );
    return rows
        .filter(
            (row) =>
                row.sourceKind === "manual" ||
                translationSourceMatchesCurrentSource({
                    translationSourceLanguageCode: row.sourceLanguageCode,
                    currentSourceLanguageCode: source.sourceLanguageCode,
                }),
        )
        .map((row) => row.languageCode);
}

export async function fetchSeedOpinionSources({
    db,
    conversationId,
    conversationSlugId,
}: {
    db: PostgresDatabase;
    conversationId: number;
    conversationSlugId: string;
}): Promise<OpinionContentSource[]> {
    return await db
        .select({
            conversationId: opinionTable.conversationId,
            conversationSlugId: conversationTable.slugId,
            opinionSlugId: opinionTable.slugId,
            contentId: opinionContentTable.id,
            publicId: opinionContentTable.publicId,
            content: opinionContentTable.content,
            sourceLanguageCode: opinionContentTable.sourceLanguageCode,
            sourceRawLanguageCode: opinionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: opinionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                opinionContentTable.sourceLanguageConfidence,
        })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                eq(opinionModerationTable.moderationAction, "hide"),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, opinionTable.currentContentId),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                eq(opinionTable.isSeed, true),
                isNull(opinionModerationTable.id),
                currentOpinionSourceCondition(),
            ),
        )
        .orderBy(asc(opinionTable.id));
}

export async function fetchCurrentSurveyQuestionSources(
    params:
        | {
              db: PostgresDatabase;
              conversationId: number;
              conversationSlugId: string;
          }
        | {
              db: PostgresDatabase;
              conversationIds: number[];
          },
): Promise<SurveyQuestionContentSource[]> {
    const { db } = params;
    const rows = await db
        .select({
            conversationId: surveyQuestionTable.conversationId,
            conversationSlugId: conversationTable.slugId,
            questionSlugId: surveyQuestionTable.slugId,
            questionId: surveyQuestionTable.id,
            contentId: surveyQuestionContentTable.id,
            publicId: surveyQuestionContentTable.publicId,
            questionText: surveyQuestionContentTable.questionText,
            sourceLanguageCode: surveyQuestionContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                surveyQuestionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                surveyQuestionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                surveyQuestionContentTable.sourceLanguageConfidence,
            optionSlugId: surveyQuestionOptionTable.slugId,
            optionContentId: surveyQuestionOptionContentTable.id,
            optionPublicId: surveyQuestionOptionContentTable.publicId,
            optionText: surveyQuestionOptionContentTable.optionText,
            optionSourceLanguageCode:
                surveyQuestionOptionContentTable.sourceLanguageCode,
            optionSourceRawLanguageCode:
                surveyQuestionOptionContentTable.sourceRawLanguageCode,
            optionSourceLanguageProvider:
                surveyQuestionOptionContentTable.sourceLanguageProvider,
            optionSourceLanguageConfidence:
                surveyQuestionOptionContentTable.sourceLanguageConfidence,
        })
        .from(surveyQuestionTable)
        .innerJoin(
            surveyConfigTable,
            and(
                eq(surveyConfigTable.id, surveyQuestionTable.surveyConfigId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, surveyQuestionTable.conversationId),
        )
        .innerJoin(
            surveyQuestionContentTable,
            eq(
                surveyQuestionContentTable.id,
                surveyQuestionTable.currentContentId,
            ),
        )
        .leftJoin(
            surveyQuestionOptionTable,
            eq(
                surveyQuestionOptionTable.surveyQuestionId,
                surveyQuestionTable.id,
            ),
        )
        .leftJoin(
            surveyQuestionOptionContentTable,
            eq(
                surveyQuestionOptionContentTable.id,
                surveyQuestionOptionTable.currentContentId,
            ),
        )
        .where(
            and(
                "conversationIds" in params
                    ? inArray(
                          surveyQuestionTable.conversationId,
                          params.conversationIds,
                      )
                    : and(
                          eq(
                              surveyQuestionTable.conversationId,
                              params.conversationId,
                          ),
                          eq(
                              conversationTable.slugId,
                              params.conversationSlugId,
                          ),
                      ),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        )
        .orderBy(
            asc(surveyQuestionTable.displayOrder),
            asc(surveyQuestionOptionTable.displayOrder),
        );

    const sources = new Map<number, SurveyQuestionContentSource>();
    for (const row of rows) {
        const existing = sources.get(row.questionId);
        const source = existing ?? {
            conversationId: row.conversationId,
            conversationSlugId: row.conversationSlugId,
            questionSlugId: row.questionSlugId,
            questionId: row.questionId,
            contentId: row.contentId,
            publicId: row.publicId,
            questionText: row.questionText,
            sourceLanguageCode: row.sourceLanguageCode,
            sourceRawLanguageCode: row.sourceRawLanguageCode,
            sourceLanguageProvider: row.sourceLanguageProvider,
            sourceLanguageConfidence: row.sourceLanguageConfidence,
            options: [],
        };
        if (
            row.optionSlugId !== null &&
            row.optionContentId !== null &&
            row.optionPublicId !== null &&
            row.optionText !== null
        ) {
            source.options.push({
                optionSlugId: row.optionSlugId,
                contentId: row.optionContentId,
                publicId: row.optionPublicId,
                optionText: row.optionText,
                sourceLanguageCode: row.optionSourceLanguageCode,
                sourceRawLanguageCode: row.optionSourceRawLanguageCode,
                sourceLanguageProvider: row.optionSourceLanguageProvider,
                sourceLanguageConfidence: row.optionSourceLanguageConfidence,
            });
        }
        if (existing === undefined) {
            sources.set(row.questionId, source);
        }
    }
    return [...sources.values()];
}

export async function createEagerContentTranslationWorkForConversation({
    db,
    conversationSlugId,
    now,
    log,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    now: Date;
    log: Pick<BaseLogger, "info" | "error">;
}): Promise<number[]> {
    const conversationSource = await fetchConversationSource({
        db,
        conversationSlugId,
    });
    if (conversationSource === undefined) {
        log.info(
            { conversationSlugId },
            "[ContentTranslation] Skipped eager scheduling: conversation source not found",
        );
        return [];
    }
    const targetLanguagePolicy =
        await resolveConversationTranslationTargetLanguagePolicy({
            db,
            source: conversationSource,
        });
    if (
        !targetLanguagePolicy.dynamicTranslationEnabled ||
        !targetLanguagePolicy.effectiveTargetLanguageCodes.length
    )
        return [];
    const surveySources = await fetchCurrentSurveyQuestionSources({
        db,
        conversationId: conversationSource.conversationId,
        conversationSlugId,
    });
    const seedOpinionSources =
        conversationSource.conversationType === "polis"
            ? await fetchSeedOpinionSources({
                  db,
                  conversationId: conversationSource.conversationId,
                  conversationSlugId,
              })
            : [];

    return await createEagerContentTranslationWorkForKnownConversation({
        db,
        conversationSource,
        targetLanguagePolicy,
        surveySources,
        seedOpinionSources,
        rankingItemSources:
            conversationSource.conversationType === "prioritizing"
                ? "current_seeds"
                : [],
        now,
        log,
    });
}

export async function createEagerContentTranslationWorkForOpinion({
    db,
    source,
    now,
}: {
    db: PostgresDatabase;
    source: OpinionContentSource;
    now: Date;
    log: Pick<BaseLogger, "info" | "error">;
}): Promise<number[]> {
    const conversationSource = await fetchConversationSource({
        db,
        conversationSlugId: source.conversationSlugId,
    });
    if (conversationSource === undefined) return [];
    const policy = await resolveConversationTranslationTargetLanguagePolicy({
        db,
        source: conversationSource,
    });
    if (!policy.dynamicTranslationEnabled) return [];
    const workIds: number[] = [];
    for (const targetLanguageCode of policy.effectiveTargetLanguageCodes) {
        if (
            !shouldTranslateContent({
                sourceLanguageCode: source.sourceLanguageCode,
                sourceRawLanguageCode: source.sourceRawLanguageCode,
                targetLanguageCode,
            })
        )
            continue;
        if (await hasOpinionTranslation({ db, source, targetLanguageCode }))
            continue;
        workIds.push(
            ...(await createEagerTranslationWorkBatch({
                db,
                now,
                inputs: [
                    {
                        conversationId: source.conversationId,
                        sourceKind: "opinion",
                        sourceContentId: source.contentId,
                        targetLanguageCode,
                    },
                ],
            })),
        );
    }
    return workIds;
}

// Project changes and Mapping edits both revisit unchanged versions. Only
// load metadata for eligible current seeds, in stable primary-key order.
async function scheduleSeedTranslations({
    db,
    scope,
    targetLanguageCode,
    now,
}: {
    db: PostgresDatabase;
    scope: { conversationIds: number[] } | { contentIds: number[] };
    now: Date;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): Promise<number[]> {
    const workIds: number[] = [];
    const output = opinionContentTranslationTable;
    let afterId: number | undefined;
    for (;;) {
        const rows = await db
            .select({
                id: opinionTable.id,
                conversationId: opinionTable.conversationId,
                contentId: opinionContentTable.id,
                sourceLanguageCode: opinionContentTable.sourceLanguageCode,
                sourceRawLanguageCode:
                    opinionContentTable.sourceRawLanguageCode,
                output: {
                    id: output.id,
                    sourceLanguageCode: output.sourceLanguageCode,
                },
            })
            .from(opinionTable)
            .innerJoin(
                opinionContentTable,
                eq(opinionContentTable.id, opinionTable.currentContentId),
            )
            .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .leftJoin(
                opinionModerationTable,
                and(
                    eq(opinionModerationTable.opinionId, opinionTable.id),
                    eq(opinionModerationTable.moderationAction, "hide"),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .leftJoin(
                output,
                and(
                    eq(output.opinionContentId, opinionContentTable.id),
                    eq(output.displayLanguageCode, targetLanguageCode),
                ),
            )
            .where(
                and(
                    "conversationIds" in scope
                        ? inArray(
                              opinionTable.conversationId,
                              scope.conversationIds,
                          )
                        : inArray(opinionContentTable.id, scope.contentIds),
                    eq(opinionTable.isSeed, true),
                    currentOpinionSourceCondition(),
                    isNull(opinionModerationTable.id),
                    afterId === undefined
                        ? undefined
                        : gt(opinionTable.id, afterId),
                ),
            )
            .orderBy(asc(opinionTable.id))
            .limit(eagerBatchSize);
        const inputs: TranslationWorkInput[] = [];
        for (const source of rows) {
            if (!shouldTranslateContent({ ...source, targetLanguageCode }))
                continue;
            if (
                source.output &&
                translationSourceMatchesCurrentSource({
                    translationSourceLanguageCode:
                        source.output.sourceLanguageCode,
                    currentSourceLanguageCode: source.sourceLanguageCode,
                })
            )
                continue;
            inputs.push({
                conversationId: source.conversationId,
                sourceKind: "opinion",
                sourceContentId: source.contentId,
                targetLanguageCode,
            });
        }
        workIds.push(
            ...(await createEagerTranslationWorkBatch({ db, inputs, now })),
        );
        afterId = rows.at(-1)?.id;
        if (rows.length < eagerBatchSize || afterId === undefined) break;
    }
    return workIds;
}

// Changing languages also affects unchanged items. Select only current public
// seed versions, without loading their text or historical participant entries.
async function* rankingItemsForTranslation({
    db,
    conversationIds,
    targetLanguageCode,
    rankingItemSources,
}: {
    db: PostgresDatabase;
    conversationIds: number[];
    targetLanguageCode: SupportedDisplayLanguageCodes;
    rankingItemSources: ScheduleEagerKnownConversationContentTranslationParams["rankingItemSources"];
}) {
    if (rankingItemSources !== "current_seeds") {
        yield rankingItemSources;
        return;
    }
    const item = rankingItemTable;
    const content = rankingItemContentTable;
    const output = rankingItemContentTranslationTable;
    let afterId: number | undefined;
    for (;;) {
        const rows = await db
            .select({
                itemId: item.id,
                conversationId: item.conversationId,
                contentId: content.id,
                sourceLanguageCode: content.sourceLanguageCode,
                sourceRawLanguageCode: content.sourceRawLanguageCode,
                translation: {
                    id: output.id,
                    sourceLanguageCode: output.sourceLanguageCode,
                },
            })
            .from(item)
            .innerJoin(content, eq(content.id, item.currentContentId))
            .leftJoin(userTable, eq(userTable.id, item.authorId))
            .leftJoin(
                output,
                and(
                    eq(output.rankingItemContentId, content.id),
                    eq(output.displayLanguageCode, targetLanguageCode),
                ),
            )
            .where(
                and(
                    inArray(item.conversationId, conversationIds),
                    eq(item.isSeed, true),
                    afterId === undefined ? undefined : gt(item.id, afterId),
                    currentRankingItemSourceCondition(),
                ),
            )
            .orderBy(asc(item.id))
            .limit(eagerBatchSize);
        yield rows.filter(
            ({ translation, sourceLanguageCode }) =>
                !translation ||
                !translationSourceMatchesCurrentSource({
                    translationSourceLanguageCode:
                        translation.sourceLanguageCode,
                    currentSourceLanguageCode: sourceLanguageCode,
                }),
        );
        afterId = rows.at(-1)?.itemId;
        if (rows.length < eagerBatchSize || afterId === undefined) return;
    }
}

async function scheduleRankingTranslations({
    now,
    ...params
}: Parameters<typeof rankingItemsForTranslation>[0] & { now: Date }) {
    const { db, targetLanguageCode } = params;
    const workIds: number[] = [];
    for await (const items of rankingItemsForTranslation(params)) {
        const inputs = items
            .filter((source) =>
                shouldTranslateContent({ ...source, targetLanguageCode }),
            )
            .map(
                (source): TranslationWorkInput => ({
                    conversationId: source.conversationId,
                    sourceKind: "ranking_item",
                    rankingItemContentId: source.contentId,
                    targetLanguageCode,
                }),
            );
        workIds.push(
            ...(await createEagerTranslationWorkBatch({ db, inputs, now })),
        );
    }
    return workIds;
}

export async function scheduleSurveyTranslations({
    db,
    surveySources,
    targetLanguageCode,
    now,
}: Pick<
    ScheduleEagerKnownConversationContentTranslationParams,
    "db" | "surveySources" | "now"
> & {
    targetLanguageCode: SupportedDisplayLanguageCodes;
    log?: Pick<BaseLogger, "info">;
}): Promise<number[]> {
    const questions = surveySources.filter((source) =>
        shouldTranslateSurveyQuestionSource({ source, targetLanguageCode }),
    );
    const localized = await buildSurveyQuestionResponses({
        db,
        sources: questions,
        targetLanguageCode,
        requestMode: "queue_if_missing",
    });
    const inputs: TranslationWorkInput[] = [];
    for (const [index, source] of questions.entries()) {
        const { content } = localized[index];
        if (
            content.kind !== "translatable" ||
            content.variants.translated !== undefined
        )
            continue;
        inputs.push({
            conversationId: source.conversationId,
            sourceKind: "survey_question",
            surveyQuestionContentId: source.contentId,
            surveyQuestionOptionContentIds:
                getSurveyQuestionOptionContentIds(source),
            targetLanguageCode,
        });
    }
    return await createEagerTranslationWorkBatch({ db, inputs, now });
}

/** The caller holds the lifecycle locks for these inherited activities and
 * schedules the shared project survey once with the project itself. */
export async function scheduleInheritedConversationTranslations({
    db,
    inheritedConversationRows,
    targetLanguageCodes,
    now,
}: {
    db: PostgresTransaction;
    inheritedConversationRows: readonly {
        conversationId: number;
        conversationType: typeof conversationTable.$inferSelect.conversationType;
        isImporting: boolean;
    }[];
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}): Promise<number[]> {
    if (!targetLanguageCodes.length) return [];
    const activities = inheritedConversationRows.filter(
        (row) => !row.isImporting,
    );
    const workIds: number[] = [];
    for (let offset = 0; offset < activities.length; offset += eagerBatchSize) {
        const page = activities.slice(offset, offset + eagerBatchSize);
        const conversationIds = page.map((row) => row.conversationId);
        const mappingIds = page
            .filter((row) => row.conversationType === "polis")
            .map((row) => row.conversationId);
        const rankingIds = page
            .filter((row) => row.conversationType === "prioritizing")
            .map((row) => row.conversationId);
        const gatheringIds = page
            .filter((row) => row.conversationType === "gathering")
            .map((row) => row.conversationId);
        const surveySources = await fetchCurrentSurveyQuestionSources({
            db,
            conversationIds,
        });
        const content = conversationContentTable;
        const output = conversationContentTranslationTable;
        for (const targetLanguageCode of targetLanguageCodes) {
            const titles = await db
                .select({
                    conversationId: conversationTable.id,
                    contentId: content.id,
                    sourceLanguageCode: content.sourceLanguageCode,
                    sourceRawLanguageCode: content.sourceRawLanguageCode,
                    translation: {
                        id: output.id,
                        sourceLanguageCode: output.sourceLanguageCode,
                    },
                })
                .from(conversationTable)
                .innerJoin(
                    content,
                    eq(content.id, conversationTable.currentContentId),
                )
                .leftJoin(
                    output,
                    and(
                        eq(output.conversationContentId, content.id),
                        eq(output.displayLanguageCode, targetLanguageCode),
                    ),
                )
                .where(inArray(conversationTable.id, conversationIds))
                .orderBy(asc(conversationTable.id));
            const inputs: TranslationWorkInput[] = [];
            for (const source of titles) {
                if (!shouldTranslateContent({ ...source, targetLanguageCode }))
                    continue;
                if (
                    source.translation &&
                    translationSourceMatchesCurrentSource({
                        translationSourceLanguageCode:
                            source.translation.sourceLanguageCode,
                        currentSourceLanguageCode: source.sourceLanguageCode,
                    })
                )
                    continue;
                inputs.push({
                    sourceKind: "conversation",
                    conversationId: source.conversationId,
                    sourceContentId: source.contentId,
                    targetLanguageCode,
                });
            }
            workIds.push(
                ...(await createEagerTranslationWorkBatch({ db, inputs, now })),
            );
            if (mappingIds.length)
                workIds.push(
                    ...(await scheduleSeedTranslations({
                        db,
                        scope: { conversationIds: mappingIds },
                        targetLanguageCode,
                        now,
                    })),
                );
            if (rankingIds.length)
                workIds.push(
                    ...(await scheduleRankingTranslations({
                        db,
                        conversationIds: rankingIds,
                        rankingItemSources: "current_seeds",
                        targetLanguageCode,
                        now,
                    })),
                );
            for (
                let start = 0;
                start < surveySources.length;
                start += eagerBatchSize
            ) {
                workIds.push(
                    ...(await scheduleSurveyTranslations({
                        db,
                        surveySources: surveySources.slice(
                            start,
                            start + eagerBatchSize,
                        ),
                        targetLanguageCode,
                        now,
                    })),
                );
            }
        }
        if (gatheringIds.length) {
            for await (const inputs of gatheringTranslationBatches({
                tx: db,
                conversationIds: gatheringIds,
                targetLanguageCodes,
                scope: { kind: "conversation" },
            })) {
                workIds.push(
                    ...(await createEagerTranslationWorkBatch({
                        db,
                        inputs,
                        now,
                    })),
                );
            }
        }
    }
    return workIds;
}

export async function createEagerContentTranslationWorkForKnownConversation({
    db,
    conversationSource,
    targetLanguagePolicy,
    surveySources,
    seedOpinionSources,
    rankingItemSources,
    now,
    log,
}: ScheduleEagerKnownConversationContentTranslationParams): Promise<number[]> {
    const conversationSlugId = conversationSource.conversationSlugId;
    if (!targetLanguagePolicy.dynamicTranslationEnabled) {
        log.info(
            {
                conversationSlugId,
                conversationId: conversationSource.conversationId,
                languageSettingsSource:
                    conversationSource.languageSettingsSource,
            },
            "[ContentTranslation] Skipped eager scheduling: dynamic translation disabled",
        );
        return [];
    }
    const targetLanguageCodes =
        targetLanguagePolicy.effectiveTargetLanguageCodes;
    if (targetLanguageCodes.length === 0) {
        log.info(
            {
                conversationSlugId,
                conversationId: conversationSource.conversationId,
                languageSettingsSource:
                    conversationSource.languageSettingsSource,
                sourceLanguageCode: conversationSource.sourceLanguageCode,
                sourceRawLanguageCode: conversationSource.sourceRawLanguageCode,
                detectedTargetLanguageCode:
                    targetLanguagePolicy.detectedTargetLanguageCode,
                manualTargetLanguageCodes:
                    targetLanguagePolicy.manualTargetLanguageCodes,
            },
            "[ContentTranslation] Skipped eager scheduling: no target languages",
        );
        return [];
    }

    log.info(
        {
            conversationSlugId,
            conversationId: conversationSource.conversationId,
            projectId: conversationSource.projectId,
            languageSettingsSource: conversationSource.languageSettingsSource,
            sourceLanguageCode: conversationSource.sourceLanguageCode,
            sourceRawLanguageCode: conversationSource.sourceRawLanguageCode,
            detectedTargetLanguageCode:
                targetLanguagePolicy.detectedTargetLanguageCode,
            manualTargetLanguageCodes:
                targetLanguagePolicy.manualTargetLanguageCodes,
            effectiveTargetLanguageCodes: targetLanguageCodes,
            surveyQuestionCount: surveySources.length,
            seedOpinionCount: seedOpinionSources.length,
            rankingItemCount:
                rankingItemSources === "current_seeds"
                    ? undefined
                    : rankingItemSources.length,
        },
        "[ContentTranslation] Scheduling eager conversation content translations",
    );

    const workIds = await scheduleProjectSurveyTranslations({
        db,
        projectId: conversationSource.projectId,
        targetLanguageCodes,
        now,
    });
    for (const targetLanguageCode of targetLanguageCodes) {
        const shouldTranslateConversation = shouldTranslateContent({
            sourceLanguageCode: conversationSource.sourceLanguageCode,
            sourceRawLanguageCode: conversationSource.sourceRawLanguageCode,
            targetLanguageCode,
        });
        const conversationTranslationExists =
            shouldTranslateConversation &&
            (await hasConversationTranslation({
                db,
                source: conversationSource,
                targetLanguageCode,
            }));
        if (shouldTranslateConversation && !conversationTranslationExists) {
            workIds.push(
                ...(await createEagerTranslationWorkBatch({
                    db,
                    inputs: [
                        {
                            conversationId: conversationSource.conversationId,
                            sourceKind: "conversation",
                            sourceContentId: conversationSource.contentId,
                            targetLanguageCode,
                        },
                    ],
                    now,
                })),
            );
        } else {
            log.info(
                {
                    conversationSlugId,
                    conversationId: conversationSource.conversationId,
                    sourceKind: "conversation",
                    sourceContentId: conversationSource.contentId,
                    targetLanguageCode,
                    sourceLanguageCode: conversationSource.sourceLanguageCode,
                    sourceRawLanguageCode:
                        conversationSource.sourceRawLanguageCode,
                    skipReason: shouldTranslateConversation
                        ? "translation_exists"
                        : "source_matches_target",
                },
                "[ContentTranslation] Skipped eager translation candidate",
            );
        }

        workIds.push(
            ...(await scheduleSurveyTranslations({
                db,
                surveySources,
                targetLanguageCode,
                now,
                log,
            })),
        );

        for (
            let offset = 0;
            offset < seedOpinionSources.length;
            offset += eagerBatchSize
        ) {
            workIds.push(
                ...(await scheduleSeedTranslations({
                    db,
                    scope: {
                        contentIds: seedOpinionSources
                            .slice(offset, offset + eagerBatchSize)
                            .map((source) => source.contentId),
                    },
                    targetLanguageCode,
                    now,
                })),
            );
        }
        workIds.push(
            ...(await scheduleRankingTranslations({
                db,
                conversationIds: [conversationSource.conversationId],
                targetLanguageCode,
                rankingItemSources,
                now,
            })),
        );
    }

    return workIds;
}

export async function enqueueEagerContentTranslationWork({
    valkey,
    workIds,
    now,
}: {
    valkey: Valkey | undefined;
    workIds: readonly number[];
    now: Date;
}): Promise<void> {
    if (!valkey || workIds.length === 0) return;
    // ZADD LT atomically inserts missing IDs and only improves existing scores,
    // including when a reader promoted a job between commit and this wakeup.
    const score = buildContentTranslationQueueScore({
        priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.eagerVisible,
        enqueuedAtMs: now.getTime(),
    });
    for (let offset = 0; offset < workIds.length; offset += eagerBatchSize) {
        const members = workIds
            .slice(offset, offset + eagerBatchSize)
            .map((id) => {
                if (!Number.isSafeInteger(id) || id <= 0)
                    throw new Error(
                        `Invalid content translation work id: ${String(id)}`,
                    );
                return { element: String(id), score };
            });
        await valkey.zadd(
            VALKEY_QUEUE_KEYS.CONTENT_TRANSLATION_DIRTY,
            members,
            { updateOptions: UpdateByScore.LESS_THAN },
        );
    }
}

export async function createEagerContentTranslationWorkForKnownProject({
    db,
    source,
    targetLanguagePolicy,
    manualLanguages = [],
    now,
}: {
    db: PostgresDatabase;
    source: ProjectContentSource;
    targetLanguagePolicy: TranslationTargetLanguagePolicy;
    manualLanguages?: readonly SupportedDisplayLanguageCodes[];
    now: Date;
}): Promise<number[]> {
    const targetLanguageCodes = source.dynamicTranslationEnabled
        ? targetLanguagePolicy.effectiveTargetLanguageCodes
        : [];

    const workIds = await scheduleProjectSurveyTranslations({
        db,
        projectId: source.projectId,
        targetLanguageCodes,
        now,
    });
    const eligible = targetLanguageCodes.filter(
        (targetLanguageCode) =>
            !manualLanguages.includes(targetLanguageCode) &&
            shouldTranslateContent({
                sourceLanguageCode: source.sourceLanguageCode,
                sourceRawLanguageCode: source.sourceRawLanguageCode,
                targetLanguageCode,
            }),
    );
    const translated = eligible.length
        ? await translatedProjectLanguages({
              db,
              source,
              targetLanguageCodes: eligible,
          })
        : [];
    // A manual edit satisfies outstanding work even with automatic translation off.
    await completeProjectTranslationWork({
        db,
        projectContentId: source.contentId,
        languageCodes: [...manualLanguages, ...translated],
        now,
    });
    const queued = await createEagerTranslationWorkBatch({
        db,
        inputs: eligible
            .filter((language) => !translated.includes(language))
            .map((targetLanguageCode) => ({
                conversationId: null,
                sourceKind: "project",
                projectContentId: source.contentId,
                targetLanguageCode,
            })),
        now,
    });
    return workIds.concat(queued);
}

function getFreshConversationTranslation({
    source,
    translation,
}: {
    source: ConversationContentSource;
    translation: ConversationContentTranslationData | undefined;
}): ConversationContentTranslationData | undefined {
    return translation !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: translation.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
        ? translation
        : undefined;
}

async function buildConversationResponse({
    db,
    source,
    targetLanguageCode,
    requestMode,
}: {
    db: PostgresDatabase;
    source: ConversationContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    requestMode: ContentTranslationRequestMode;
}): Promise<{
    subject: Extract<ContentTranslationSubject, { kind: "conversation" }>;
    content: LocalizedConversationContent;
}> {
    const translationRows = await db
        .select({
            translatedTitle:
                conversationContentTranslationTable.translatedTitle,
            translatedBody: conversationContentTranslationTable.translatedBody,
            sourceLanguageCode:
                conversationContentTranslationTable.sourceLanguageCode,
        })
        .from(conversationContentTranslationTable)
        .where(
            and(
                eq(
                    conversationContentTranslationTable.conversationContentId,
                    source.contentId,
                ),
                eq(
                    conversationContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const translation = translationRows.at(0);
    const freshTranslation = getFreshConversationTranslation({
        source,
        translation,
    });
    const missingTranslationStatus =
        freshTranslation === undefined
            ? await resolveMissingContentTranslationStatus({
                  db,
                  input: {
                      conversationId: source.conversationId,
                      sourceKind: "conversation",
                      sourceContentId: source.contentId,
                      targetLanguageCode,
                  },
                  translationExists: false,
                  requestMode,
              })
            : "not_requested";

    return {
        subject: {
            kind: "conversation",
            conversationSlugId: source.conversationSlugId,
        },
        content: buildLocalizedConversationContent({
            source,
            translation: freshTranslation,
            targetLanguageCode,
            missingTranslationStatus,
        }),
    };
}

async function buildProjectResponse({
    db,
    source,
    targetLanguageCode,
    requestMode,
}: {
    db: PostgresDatabase;
    source: ProjectContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    requestMode: ContentTranslationRequestMode;
}): Promise<{
    subject: Extract<ContentTranslationSubject, { kind: "project" }>;
    content: LocalizedProjectContent;
}> {
    const translationRows = await db
        .select({
            translatedTitle: projectContentTranslationTable.translatedTitle,
            translatedSubtitle:
                projectContentTranslationTable.translatedSubtitle,
            translatedBody: projectContentTranslationTable.translatedBody,
            sourceKind: projectContentTranslationTable.sourceKind,
            sourceLanguageCode:
                projectContentTranslationTable.sourceLanguageCode,
            sourceRawLanguageCode:
                projectContentTranslationTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                projectContentTranslationTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                projectContentTranslationTable.sourceLanguageConfidence,
        })
        .from(projectContentTranslationTable)
        .where(
            and(
                eq(
                    projectContentTranslationTable.projectContentId,
                    source.contentId,
                ),
                eq(
                    projectContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
                isNull(projectContentTranslationTable.deletedAt),
            ),
        )
        .limit(1);
    const translation = translationRows.at(0);
    const original = {
        title: source.title,
        subtitle: source.subtitle ?? undefined,
        bodyHtml: source.body ?? undefined,
    };
    const subject = {
        kind: "project" as const,
        projectSlug: source.projectSlug,
        sourceVersion: source.publicId,
    };
    const sourceVersion = source.publicId;

    if (translation?.sourceKind === "manual") {
        return {
            subject,
            content: {
                kind: "original_only",
                sourceVersion,
                initialMode: "original",
                variants: {
                    original: {
                        title: translation.translatedTitle,
                        subtitle: translation.translatedSubtitle ?? undefined,
                        bodyHtml: translation.translatedBody ?? undefined,
                    },
                },
            },
        };
    }

    const freshTranslation =
        translation !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: translation.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
            ? translation
            : undefined;

    if (freshTranslation !== undefined) {
        return {
            subject,
            content: {
                kind: "translatable",
                sourceVersion,
                initialMode: "translated",
                translation: {
                    ...buildTranslationMetadata({
                        targetLanguageCode,
                        sourceMetadata: source,
                        status: "completed",
                    }),
                },
                variants: {
                    original,
                    translated: {
                        title: freshTranslation.translatedTitle,
                        subtitle:
                            freshTranslation.translatedSubtitle ?? undefined,
                        bodyHtml: freshTranslation.translatedBody ?? undefined,
                    },
                },
            },
        };
    }

    return {
        subject,
        content: {
            kind: "translatable",
            sourceVersion,
            initialMode: "original",
            translation: {
                ...buildTranslationMetadata({
                    targetLanguageCode,
                    sourceMetadata: source,
                    status: await resolveMissingContentTranslationStatus({
                        db,
                        input: {
                            conversationId: null,
                            sourceKind: "project",
                            projectContentId: source.contentId,
                            targetLanguageCode,
                        },
                        translationExists: false,
                        requestMode,
                    }),
                }),
            },
            variants: {
                original,
            },
        },
    };
}

async function buildRankingItemResponse({
    db,
    source,
    targetLanguageCode,
    requestMode,
}: {
    db: PostgresDatabase;
    source: RankingItemContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    requestMode: ContentTranslationRequestMode;
}): Promise<{
    subject: Extract<ContentTranslationSubject, { kind: "ranking_item" }>;
    content: LocalizedRankingItemContent;
}> {
    const translationRows = await db
        .select({
            translatedContent:
                rankingItemContentTranslationTable.translatedContent,
            translatedTitle: rankingItemContentTranslationTable.translatedTitle,
            translatedBodyHtml:
                rankingItemContentTranslationTable.translatedBodyHtml,
            sourceLanguageCode:
                rankingItemContentTranslationTable.sourceLanguageCode,
            sourceRawLanguageCode:
                rankingItemContentTranslationTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                rankingItemContentTranslationTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                rankingItemContentTranslationTable.sourceLanguageConfidence,
        })
        .from(rankingItemContentTranslationTable)
        .where(
            and(
                eq(
                    rankingItemContentTranslationTable.rankingItemContentId,
                    source.contentId,
                ),
                eq(
                    rankingItemContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const translation = translationRows.at(0);
    const freshTranslation =
        translation !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: translation.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
            ? translation
            : undefined;
    return buildLocalizedRankingItemContent({
        source,
        translation: freshTranslation,
        targetLanguageCode,
        missingTranslationStatus:
            freshTranslation === undefined
                ? await resolveMissingContentTranslationStatus({
                      db,
                      input: {
                          conversationId: source.conversationId,
                          sourceKind: "ranking_item",
                          rankingItemContentId: source.contentId,
                          targetLanguageCode,
                      },
                      translationExists: false,
                      requestMode,
                  })
                : "not_requested",
    });
}

async function buildOpinionResponse({
    db,
    source,
    targetLanguageCode,
    requestMode,
}: {
    db: PostgresDatabase;
    source: OpinionContentSource;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    requestMode: ContentTranslationRequestMode;
}): Promise<{
    subject: Extract<ContentTranslationSubject, { kind: "opinion" }>;
    content: LocalizedOpinionContent;
}> {
    const translationRows = await db
        .select({
            translatedContent: opinionContentTranslationTable.translatedContent,
            sourceLanguageCode:
                opinionContentTranslationTable.sourceLanguageCode,
            sourceRawLanguageCode:
                opinionContentTranslationTable.sourceRawLanguageCode,
            sourceLanguageProvider:
                opinionContentTranslationTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                opinionContentTranslationTable.sourceLanguageConfidence,
        })
        .from(opinionContentTranslationTable)
        .where(
            and(
                eq(
                    opinionContentTranslationTable.opinionContentId,
                    source.contentId,
                ),
                eq(
                    opinionContentTranslationTable.displayLanguageCode,
                    targetLanguageCode,
                ),
            ),
        )
        .limit(1);
    const translation = translationRows.at(0);
    const freshTranslation =
        translation !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: translation.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
            ? translation
            : undefined;
    const original = { content: source.content };

    if (freshTranslation !== undefined) {
        return {
            subject: {
                kind: "opinion",
                conversationSlugId: source.conversationSlugId,
                opinionSlugId: source.opinionSlugId,
                sourceVersion: source.publicId,
            },
            content: {
                kind: "translatable",
                sourceVersion: source.publicId,
                initialMode: "translated",
                translation: {
                    ...buildTranslationMetadata({
                        targetLanguageCode,
                        sourceMetadata: source,
                        status: "completed",
                    }),
                },
                variants: {
                    original,
                    translated: { content: freshTranslation.translatedContent },
                },
            },
        };
    }

    return {
        subject: {
            kind: "opinion",
            conversationSlugId: source.conversationSlugId,
            opinionSlugId: source.opinionSlugId,
            sourceVersion: source.publicId,
        },
        content: {
            kind: "translatable",
            sourceVersion: source.publicId,
            initialMode: "original",
            translation: {
                ...buildTranslationMetadata({
                    targetLanguageCode,
                    sourceMetadata: source,
                    status: await resolveMissingContentTranslationStatus({
                        db,
                        input: {
                            conversationId: source.conversationId,
                            sourceKind: "opinion",
                            sourceContentId: source.contentId,
                            targetLanguageCode,
                        },
                        translationExists: false,
                        requestMode,
                    }),
                }),
            },
            variants: {
                original,
            },
        },
    };
}

export async function requestContentTranslation({
    subject,
    requesterIsSiteModerator,
    ...request
}: RequestContentTranslationParams) {
    if (subject.kind === "project") {
        return await requestProjectContentTranslation({
            ...request,
            projectSlug: subject.projectSlug,
            sourceVersion: subject.sourceVersion,
        });
    }

    if (subject.kind === "survey_question") {
        return await requestSurveyQuestionContentTranslation({
            ...request,
            conversationSlugId: subject.conversationSlugId,
            questionSlugId: subject.questionSlugId,
        });
    }

    if (subject.kind === "conversation") {
        return await requestConversationContentTranslation({
            ...request,
            conversationSlugId: subject.conversationSlugId,
        });
    }

    const {
        db,
        valkey,
        queueScript,
        targetLanguageCode,
        requestMode,
        now,
        log,
        beforeQueueTranslationWork,
    } = request;
    if (subject.kind === "ranking_item") {
        const source = await fetchRankingItemSource({
            db,
            conversationSlugId: subject.conversationSlugId,
            itemSlugId: subject.itemSlugId,
            sourceVersion: subject.sourceVersion,
        });
        if (source === undefined) {
            return undefined;
        }
        const translationExists = await hasRankingItemTranslation({
            db,
            source,
            targetLanguageCode,
        });
        const skipTranslation = !shouldTranslateContent({
            sourceLanguageCode: source.sourceLanguageCode,
            sourceRawLanguageCode: source.sourceRawLanguageCode,
            targetLanguageCode,
        });
        const effectiveRequestMode = skipTranslation
            ? "read_existing"
            : requestMode;
        if (
            shouldQueueTranslationWork({
                requestMode: effectiveRequestMode,
                translationExists,
            }) &&
            !skipTranslation
        ) {
            await queueMissingTranslationWork({
                beforeQueueTranslationWork,
                db,
                valkey,
                queueScript,
                input: {
                    conversationId: source.conversationId,
                    sourceKind: "ranking_item",
                    rankingItemContentId: source.contentId,
                    targetLanguageCode,
                },
                translationExists,
                now,
                log,
                priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
            });
        }
        return await buildRankingItemResponse({
            db,
            source,
            targetLanguageCode,
            requestMode: effectiveRequestMode,
        });
    }

    const source = await fetchOpinionSource({
        db,
        conversationSlugId: subject.conversationSlugId,
        opinionSlugId: subject.opinionSlugId,
        sourceVersion: subject.sourceVersion,
        requesterIsSiteModerator,
    });
    if (source === undefined) {
        return undefined;
    }
    const translationExists = await hasOpinionTranslation({
        db,
        source,
        targetLanguageCode,
    });
    const skipTranslation = !shouldTranslateContent({
        sourceLanguageCode: source.sourceLanguageCode,
        sourceRawLanguageCode: source.sourceRawLanguageCode,
        targetLanguageCode,
    });
    const effectiveRequestMode =
        skipTranslation || source.isHidden ? "read_existing" : requestMode;
    if (
        shouldQueueTranslationWork({
            requestMode: effectiveRequestMode,
            translationExists,
        }) &&
        !skipTranslation
    ) {
        await queueMissingTranslationWork({
            beforeQueueTranslationWork,
            db,
            valkey,
            queueScript,
            input: {
                conversationId: source.conversationId,
                sourceKind: "opinion",
                sourceContentId: source.contentId,
                targetLanguageCode,
            },
            translationExists,
            now,
            log,
            priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
        });
    }
    return await buildOpinionResponse({
        db,
        source,
        targetLanguageCode,
        requestMode: effectiveRequestMode,
    });
}

export async function requestProjectContentTranslation({
    db,
    valkey,
    queueScript,
    projectSlug,
    sourceVersion,
    targetLanguageCode,
    requestMode,
    now,
    log,
    beforeQueueTranslationWork,
    checkProjectRevision,
}: RequestProjectContentTranslationParams) {
    const source = await fetchProjectContentSource({
        db,
        projectSlug,
    });
    if (source === undefined) {
        return undefined;
    }
    if (sourceVersion !== undefined && source.publicId !== sourceVersion) {
        return undefined;
    }
    // The legacy UUID survives edits. Check the text before returning a
    // replacement translation or joining its newly scheduled eager work.
    checkProjectRevision?.(source);
    const translated = await translatedProjectLanguages({
        db,
        source,
        targetLanguageCodes: [targetLanguageCode],
    });
    const translationExists = translated.includes(targetLanguageCode);
    const skipTranslation = !shouldTranslateContent({
        sourceLanguageCode: source.sourceLanguageCode,
        sourceRawLanguageCode: source.sourceRawLanguageCode,
        targetLanguageCode,
    });
    const effectiveRequestMode = skipTranslation
        ? "read_existing"
        : requestMode;
    if (
        shouldQueueTranslationWork({
            requestMode: effectiveRequestMode,
            translationExists,
        }) &&
        !skipTranslation
    ) {
        await queueMissingTranslationWork({
            beforeQueueTranslationWork,
            db,
            valkey,
            queueScript,
            input: {
                conversationId: null,
                sourceKind: "project",
                projectContentId: source.contentId,
                targetLanguageCode,
            },
            translationExists,
            now,
            log,
            priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
        });
    }
    return await buildProjectResponse({
        db,
        source,
        targetLanguageCode,
        requestMode: effectiveRequestMode,
    });
}

export async function readExistingConversationContent({
    db,
    conversationSlugId,
    targetLanguageCode,
}: Pick<
    RequestConversationContentTranslationParams,
    "db" | "conversationSlugId" | "targetLanguageCode"
>) {
    const source = await fetchConversationSource({ db, conversationSlugId });
    if (source === undefined) return undefined;
    return await buildConversationResponse({
        db,
        source,
        targetLanguageCode,
        requestMode: "read_existing",
    });
}

export async function requestConversationContentTranslation({
    db,
    valkey,
    queueScript,
    conversationSlugId,
    sourceVersion,
    targetLanguageCode,
    requestMode,
    now,
    log,
    beforeQueueTranslationWork,
}: RequestConversationContentTranslationParams) {
    const source = await fetchConversationSource({
        db,
        conversationSlugId,
    });
    if (source === undefined) {
        return undefined;
    }
    if (sourceVersion !== undefined && source.publicId !== sourceVersion) {
        return undefined;
    }
    const translationExists = await hasConversationTranslation({
        db,
        source,
        targetLanguageCode,
    });
    const skipTranslation = !shouldTranslateContent({
        sourceLanguageCode: source.sourceLanguageCode,
        sourceRawLanguageCode: source.sourceRawLanguageCode,
        targetLanguageCode,
    });
    const effectiveRequestMode = skipTranslation
        ? "read_existing"
        : requestMode;
    if (
        shouldQueueTranslationWork({
            requestMode: effectiveRequestMode,
            translationExists,
        }) &&
        !skipTranslation
    ) {
        await queueMissingTranslationWork({
            beforeQueueTranslationWork,
            db,
            valkey,
            queueScript,
            input: {
                conversationId: source.conversationId,
                sourceKind: "conversation",
                sourceContentId: source.contentId,
                targetLanguageCode,
            },
            translationExists,
            now,
            log,
            priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
        });
    }
    return await buildConversationResponse({
        db,
        source,
        targetLanguageCode,
        requestMode: effectiveRequestMode,
    });
}

export async function requestSurveyQuestionContentTranslation({
    db,
    valkey,
    queueScript,
    conversationSlugId,
    questionSlugId,
    targetLanguageCode,
    requestMode,
    now,
    log,
    beforeQueueTranslationWork,
}: RequestSurveyQuestionContentTranslationParams) {
    const source = await fetchSurveyQuestionSource({
        db,
        conversationSlugId,
        questionSlugId,
    });
    if (source === undefined) {
        return undefined;
    }
    const effectiveRequestMode = shouldTranslateSurveyQuestionSource({
        source,
        targetLanguageCode,
    })
        ? requestMode
        : "read_existing";
    const [response] = await buildSurveyQuestionResponses({
        db,
        sources: [source],
        targetLanguageCode,
        requestMode: effectiveRequestMode,
    });
    if (response.content.kind !== "translatable") return response;
    const translationExists =
        response.content.variants.translated !== undefined;
    if (
        shouldQueueTranslationWork({
            requestMode: effectiveRequestMode,
            translationExists,
        })
    ) {
        await queueMissingTranslationWork({
            beforeQueueTranslationWork,
            db,
            valkey,
            queueScript,
            input: {
                conversationId: source.conversationId,
                sourceKind: "survey_question",
                surveyQuestionContentId: source.contentId,
                surveyQuestionOptionContentIds:
                    getSurveyQuestionOptionContentIds(source),
                targetLanguageCode,
            },
            translationExists,
            now,
            log,
            priority: CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
        });
    }
    return response;
}
