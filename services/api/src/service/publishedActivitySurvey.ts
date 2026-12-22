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
import { activitySurveySaveTable } from "@/shared-backend/schema.js";
import {
    comparisonContributors,
    gatheringParticipants,
} from "./activitySurveyReport.js";
import {
    loadSurveyActivity,
    lockSurveyActivity,
    type SurveyEditorScope,
} from "./activitySurveyAccess.js";
import { loadSurveyDefinitions } from "./participantProjectSurvey.js";
import { projectSurveyDefinition } from "./survey/questions.js";
import { queueConversationSurveyUpdatedEvent } from "./realtimeEventOutbox.js";
import {
    buildSurveyAnalysisRefreshContext,
    lockConversationForSurveyEdit,
    needsSurveyPublication,
    type PreparedSurveyLanguage,
    saveActivitySurveyDefinition,
} from "./survey.js";
import {
    activitySurveyVersion,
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
    const version = activitySurveyVersion({
        conversationSlugId: activity.slugId,
        latest: definitions.activity,
    });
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
            const { conversationId, conversationType, projectSlugId } =
                activity;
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
            const participantIds =
                definitions.activity?.deletedAt !== null
                    ? undefined
                    : conversationType === "gathering"
                      ? await gatheringParticipants(scope)
                      : activity.prioritizationType === "comparisons"
                        ? await comparisonContributors(scope)
                        : undefined;
            const surveyScope = {
                ...scope,
                latestActivity: definitions.activity,
            };
            const context =
                activity.prioritizationType === "qv"
                    ? undefined
                    : await loadSurveyResultsContext({
                          ...surveyScope,
                          participantIds,
                          conversationType,
                      });
            const config = context
                ? context.activeSurveyConfig
                : await getActiveSurveyConfigRecord(surveyScope);
            return {
                version,
                access,
                confirmed,
                projectSlugId,
                projectSurvey: definitions.project?.config
                    ? projectSurveyDefinition(definitions.project.config)
                    : undefined,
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
    preparedLanguage,
    now,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    survey: NonNullable<z.infer<typeof Dto.savePublishedActivity>["survey"]>;
    preparedLanguage: PreparedSurveyLanguage;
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
    const { effect, workIds } = await saveActivitySurveyDefinition({
        db: tx,
        conversationId,
        conversationSlugId,
        surveyConfig,
        now,
        preparedLanguage,
    });
    await queueConversationSurveyUpdatedEvent({
        db: tx,
        conversationSlugId,
        configChanged: true,
    });
    const refresh = needsSurveyPublication({ conversation, effect });
    return { workIds, refresh };
}
