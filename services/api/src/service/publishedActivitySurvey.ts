import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { isPostgresText } from "@/shared/shared.js";
import type { Dto } from "@/shared/types/dto.js";
import type { SurveyConfig } from "@/shared/types/zod.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { activitySurveySaveTable } from "@/shared-backend/schema.js";
import { shouldRecomputeAnalysisForSurveyConfigChange } from "@/shared-backend/surveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import {
    comparisonContributors,
    gatheringParticipants,
} from "./activitySurveyReport.js";
import { wakeTranslationWorker } from "./translationWakeup.js";
import {
    loadSurveyActivity,
    lockSurveyActivity,
    type SurveyEditorScope,
} from "./activitySurveyAccess.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import { queueConversationSurveyUpdatedEvent } from "./realtimeEventOutbox.js";
import {
    buildSurveyAnalysisRefreshContext,
    lockConversationForSurveyEdit,
    scheduleConversationAnalysisForSurveyChange,
    saveActivitySurveyDefinition,
    wakeScheduledConversationAnalysisForSurveyChange,
} from "./survey.js";
import {
    getActiveSurveyConfigRecord,
    surveyQuestionToConfig,
} from "./surveyParticipation.js";
import {
    buildSurveyCompletionCounts,
    loadSurveyResultsContext,
} from "./surveyResults.js";

async function loadEditor(scope: SurveyEditorScope) {
    const { db } = scope;
    const { activity, access } = await loadSurveyActivity(scope);
    const definitions = await loadSurveyDefinitions({
        db,
        conversationId: activity.conversationId,
    });
    const latest = definitions.activity;
    // Revision numbers restart after retirement. Include the generation and
    // tombstone without putting internal config IDs in the management contract.
    const version = createHash("sha256")
        .update(
            JSON.stringify([
                activity.slugId,
                latest?.id,
                latest?.currentRevision,
                latest?.deletedAt !== null,
            ]),
        )
        .digest("hex");
    return { activity, definitions, version, access } as const;
}

export async function readPublishedActivitySurvey({
    db,
    userId,
    conversationSlugId,
    checkSaveId,
}: SurveyEditorScope &
    z.infer<typeof Dto.readPublishedActivitySurvey>): Promise<
    z.infer<typeof Dto.publishedActivitySurvey>
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const { activity, definitions, version, access } = await loadEditor(
                { db: tx, userId, conversationSlugId },
            );
            const {
                conversationId,
                conversationType,
                projectSlugId,
            } = activity;
            const scope = { db: tx, conversationId };
            const confirmed =
                checkSaveId !== undefined &&
                (
                    await tx
                        .select({ id: activitySurveySaveTable.saveId })
                        .from(activitySurveySaveTable)
                        .where(
                            and(
                                eq(activitySurveySaveTable.saveId, checkSaveId),
                                eq(
                                    activitySurveySaveTable.conversationId,
                                    conversationId,
                                ),
                                eq(activitySurveySaveTable.userId, userId),
                            ),
                        )
                ).length > 0;
            // Count contributors before survey filtering, otherwise people who
            // need to update an answer disappear from the completion summary.
            const participantIds =
                definitions.activity?.deletedAt !== null
                    ? undefined
                    : conversationType === "gathering"
                      ? await gatheringParticipants(scope)
                      : activity.prioritizationType === "comparisons"
                        ? await comparisonContributors(scope)
                        : undefined;
            // The prioritizing completion query counts comparison answers.
            // QV edits and receipts need only the definition, not ballot data.
            const context =
                activity.prioritizationType === "qv"
                    ? undefined
                    : await loadSurveyResultsContext({
                          ...scope,
                          participantIds,
                          conversationType,
                      });
            const config = context
                ? context.activeSurveyConfig
                : await getActiveSurveyConfigRecord(scope);
            return {
                version,
                access,
                confirmed,
                projectSlugId,
                projectSurvey: definitions.project?.definition ?? undefined,
                surveyConfig: config
                    ? {
                          questions: config.questions.map((question) =>
                              surveyQuestionToConfig({ question }),
                          ),
                      }
                    : null,
                semanticVersions: Object.fromEntries(
                    config?.questions.map((q) => [
                        q.slugId,
                        q.currentSemanticVersion,
                    ]) ?? [],
                ),
                counts: context?.activeSurveyConfig
                    ? buildSurveyCompletionCounts({ context })
                    : undefined,
                affectsVotes: conversationType !== "gathering",
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

function validateEdit({
    current,
    surveyConfig,
}: {
    current: Awaited<ReturnType<typeof getActiveSurveyConfigRecord>>;
    surveyConfig: SurveyConfig | null;
}) {
    if (!surveyConfig) {
        if (!current) throw httpErrors.conflict();
        return;
    }
    if (!surveyConfig.questions.length) throw httpErrors.badRequest();
    const questions = new Map(current?.questions.map((q) => [q.slugId, q]));
    for (const [index, question] of surveyConfig.questions.entries()) {
        const original = question.questionSlugId
            ? questions.get(question.questionSlugId)
            : undefined;
        const choices = new Set(
            original?.options.map((option) => option.slugId),
        );
        const labels = new Set(
            question.options.map(({ optionText }) =>
                optionText.trim().toLowerCase(),
            ),
        );
        if (
            (question.questionSlugId !== undefined && !original) ||
            question.displayOrder !== index ||
            !question.questionText.trim() ||
            !isPostgresText(question.questionText) ||
            labels.size !== question.options.length ||
            question.options.some(
                (option, position) =>
                    (option.optionSlugId !== undefined &&
                        !choices.has(option.optionSlugId)) ||
                    option.displayOrder !== position ||
                    !isPostgresText(option.optionText) ||
                    !option.optionText.trim(),
            )
        )
            throw httpErrors.badRequest("Invalid survey definition");
    }
}

export async function applyPublishedActivitySurvey({
    db: tx,
    userId,
    conversationSlugId,
    survey,
    legacySaveId,
    googleCloudCredentials,
    now,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    survey: NonNullable<z.infer<typeof Dto.savePublishedActivity>["survey"]>;
    legacySaveId?: string;
    googleCloudCredentials?: GoogleCloudCredentials;
    now: Date;
}) {
    const scope = { db: tx, userId, conversationSlugId };
    const { surveyConfig } = survey;
    let conversation;
    if ("expectedSurveyConfig" in survey) {
        conversation = await lockConversationForSurveyEdit({
            ...scope,
            expectedQvSurvey: survey.expectedSurveyConfig,
        });
    } else {
        await lockSurveyActivity(scope);
        const { activity, version, access } = await loadEditor(scope);
        if (version !== survey.expectedVersion || access !== "edit")
            throw httpErrors.conflict();
        conversation = buildSurveyAnalysisRefreshContext(activity);
    }
    const { conversationId } = conversation;
    validateEdit({
        current: await getActiveSurveyConfigRecord({ db: tx, conversationId }),
        surveyConfig,
    });
    if (legacySaveId !== undefined) {
        const receipt = await tx
            .insert(activitySurveySaveTable)
            .values({ saveId: legacySaveId, conversationId, userId })
            .onConflictDoNothing()
            .returning({ id: activitySurveySaveTable.saveId });
        if (!receipt.length) throw httpErrors.conflict();
    }
    const { effect, workIds } = await saveActivitySurveyDefinition({
        db: tx,
        conversationId,
        conversationSlugId,
        surveyConfig,
        now,
        googleCloudCredentials,
    });
    await queueConversationSurveyUpdatedEvent({
        db: tx,
        conversationSlugId,
        configChanged: true,
    });
    // Mapping captures labels and order alongside results. Even a correction
    // needs a new current capture; retained checkpoints keep their own text.
    const refresh =
        conversation.conversationType === "polis" ||
        shouldRecomputeAnalysisForSurveyConfigChange(effect);
    return { workIds, conversation, refresh };
}

export async function savePublishedActivitySurvey({
    db,
    userId,
    conversationSlugId,
    expectedVersion,
    surveyConfig,
    saveId,
    googleCloudCredentials,
    valkey,
    enqueueTranslationWork,
    now,
}: SurveyEditorScope &
    z.infer<typeof Dto.savePublishedActivitySurvey> & {
        googleCloudCredentials?: GoogleCloudCredentials;
        enqueueTranslationWork: (workIds: number[]) => Promise<void>;
        valkey?: Valkey;
        now: Date;
    }) {
    const scheduled = await getPrimaryDatabase(db).transaction(async (tx) => {
        const { workIds, conversation, refresh } =
            await applyPublishedActivitySurvey({
                db: tx,
                userId,
                conversationSlugId,
                survey: { expectedVersion, surveyConfig },
                legacySaveId: saveId,
                googleCloudCredentials,
                now,
            });
        const wake =
            refresh &&
            (await scheduleConversationAnalysisForSurveyChange({
                db: tx,
                conversation,
            }));
        return { workIds, conversation: wake ? conversation : undefined };
    });
    await wakeTranslationWorker({
        workIds: scheduled.workIds,
        enqueueTranslationWork,
    });
    if (scheduled.conversation)
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: scheduled.conversation,
            valkey,
        });
    return { success: true } as const;
}
