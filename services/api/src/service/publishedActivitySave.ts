import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    activitySaveReceiptTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    loadSurveyActivity,
    managedPublishedActivity,
} from "./activitySurveyAccess.js";
import {
    manageComparisonResultsVisibility,
    manageMappingResultsVisibility,
    manageQvResultsVisibility,
} from "./communityResultsVisibility.js";
import { withSeedOpinionChangeRollback } from "./conversationSeedOpinionChanges.js";
import {
    applyGatheringAdmission,
    applyManagedGatheringSeed,
    manageGatheringResultsVisibility,
} from "./gathering.js";
import { lockGatheringConversation } from "./gatheringAccess.js";
import { requireUsableActivity } from "./participationRequirements.js";
import { applyPublishedQvItems } from "./managementLinks.js";
import { applyPublishedActivitySurvey } from "./publishedActivitySurvey.js";
import { applyPublishedComparisonChanges } from "./publishedComparisonSetup.js";
import { savePublishedMappingResultPreference } from "./publishedMappingResultPreference.js";
import {
    applyPublishedMappingSetup,
    recordPublishedActivitySave,
} from "./publishedMappingSetup.js";
import { savePublishedActivityContent } from "./publishedMappingTitle.js";
import {
    applyPublishedParticipationSettings,
    lockPublishedActivity,
} from "./publishedParticipationSettings.js";
import { normalizeQvItemUpdate } from "./qvItems.js";
import {
    buildSurveyAnalysisRefreshContext,
    prepareActivitySurveyLanguage,
    scheduleConversationAnalysisForSurveyChange,
    wakeScheduledConversationAnalysisForSurveyChange,
} from "./survey.js";
import type { ValkeyRef } from "./valkeyRef.js";
import type { VoteBuffer } from "./voteBuffer.js";

type Save = z.infer<typeof Dto.savePublishedActivity>;

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
}

export async function publishedActivitySaveOutcome({
    db,
    userId,
    request: { conversationSlugId, saveId },
}: Scope & { request: z.infer<typeof Dto.publishedActivitySaveOutcome> }) {
    const primary = getPrimaryDatabase(db);
    // Resolve access and the exact receipt in the same primary snapshot.
    const rows = await primary
        .select({ saveId: activitySaveReceiptTable.saveId })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            activitySaveReceiptTable,
            and(
                eq(
                    activitySaveReceiptTable.conversationId,
                    conversationTable.id,
                ),
                eq(activitySaveReceiptTable.userId, userId),
                eq(activitySaveReceiptTable.saveId, saveId),
            ),
        )
        .where(
            managedPublishedActivity({
                db: primary,
                userId,
                conversationSlugId,
            }),
        );
    const row = rows.at(0);
    if (!row) throw httpErrors.notFound();
    return { saved: row.saveId !== null };
}

async function applySetup({
    db,
    userId,
    request,
    voteBuffer,
}: {
    db: PostgresTransaction;
    userId: string;
    request: Save;
    voteBuffer: VoteBuffer;
}) {
    const { conversationSlugId } = request;
    const scope = { db, userId, conversationSlugId };
    const workIds: number[] = [];
    let refresh = false;
    if (request.method !== "polis" && request.setup?.content) {
        const { conversationBody, ...content } = request.setup.content;
        const result = await savePublishedActivityContent({
            ...scope,
            method: request.method,
            ...content,
            body: conversationBody,
        });
        if (result.kind !== "saved") throw httpErrors.forbidden();
        workIds.push(...result.workIds);
    }

    switch (request.method) {
        case "polis": {
            const { visibility, resultPreference, ...setup } =
                request.setup ?? {};
            if (Object.keys(setup).length) {
                const applied = await applyPublishedMappingSetup({
                    db,
                    userId,
                    request: { conversationSlugId, ...setup },
                    voteBuffer,
                });
                workIds.push(...applied.workIds);
                refresh = applied.refresh;
            }
            if (resultPreference)
                await savePublishedMappingResultPreference({
                    db,
                    userId,
                    request: { conversationSlugId, ...resultPreference },
                });
            if (visibility)
                await manageMappingResultsVisibility({
                    ...scope,
                    change: visibility,
                });
            break;
        }
        case "comparisons": {
            const { changes, visibility } = request.setup ?? {};
            if (changes) {
                const result = await applyPublishedComparisonChanges({
                    ...scope,
                    changes,
                });
                if (result.kind === "rejected")
                    throw httpErrors.conflict(result.reason);
                if (result.workIds) {
                    workIds.push(...result.workIds);
                    refresh = true;
                }
            }
            if (visibility)
                await manageComparisonResultsVisibility({
                    ...scope,
                    change: visibility,
                });
            break;
        }
        case "gathering": {
            const { admission, seeds, visibility } = request.setup ?? {};
            const seen = new Set<string>();
            for (const seed of seeds ?? []) {
                if (seen.has(seed.responseSlugId))
                    throw httpErrors.conflict("Duplicate seed");
                seen.add(seed.responseSlugId);
                const result = await applyManagedGatheringSeed({
                    tx: db,
                    userId,
                    request: { conversationSlugId, ...seed },
                });
                if (result.kind === "seed") workIds.push(...result.workIds);
            }
            if (admission) {
                const conversation = await lockGatheringConversation({
                    tx: db,
                    conversationSlugId,
                    accessMode: "write",
                });
                await applyGatheringAdmission({
                    tx: db,
                    conversation,
                    ...admission,
                });
            }
            if (visibility)
                await manageGatheringResultsVisibility({
                    ...scope,
                    change: visibility,
                });
            break;
        }
        case "qv": {
            const { itemSet, visibility } = request.setup ?? {};
            if (itemSet) {
                const result = await applyPublishedQvItems({
                    ...scope,
                    update: await normalizeQvItemUpdate(itemSet),
                });
                if (result.kind === "rejected")
                    throw httpErrors.conflict(result.reason);
                workIds.push(...result.workIds);
            }
            if (visibility)
                await manageQvResultsVisibility({
                    ...scope,
                    change: visibility,
                });
            break;
        }
    }
    return { workIds, refresh };
}

export async function savePublishedActivity({
    db,
    userId,
    request,
    voteBuffer,
    valkey,
    scheduleTranslations,
}: Scope & {
    request: Save;
    voteBuffer: VoteBuffer;
    valkey: ValkeyRef["current"];
    scheduleTranslations: (ids: number[]) => Promise<void>;
}) {
    const { conversationSlugId, saveId, participation, survey } = request;
    const changesContent =
        request.method === "polis"
            ? request.setup?.conversationTitle !== undefined ||
              request.setup?.description !== undefined
            : request.setup?.content !== undefined;
    const preparedLanguage =
        survey && !changesContent
            ? await prepareActivitySurveyLanguage({
                  db,
                  userId,
                  conversationSlugId,
                  surveyConfig: survey.surveyConfig,
              })
            : undefined;
    const result = await withSeedOpinionChangeRollback({
        operation: () =>
            getPrimaryDatabase(db).transaction(async (tx) => {
                const scope = { db: tx, userId, conversationSlugId };
                const lockedProjectId = await lockPublishedActivity({
                    ...scope,
                    changesParticipation: participation !== undefined,
                });
                // Recheck membership, moderation, project and method after any lock wait.
                const { activity } = await loadSurveyActivity(scope);
                if (
                    activity.projectId !== lockedProjectId ||
                    activity.moderation === "lock"
                )
                    throw httpErrors.conflict();
                if (
                    (activity.prioritizationType ??
                        activity.conversationType) !== request.method
                )
                    throw httpErrors.notFound();
                await recordPublishedActivitySave({
                    db: tx,
                    userId,
                    saveId,
                    conversationId: activity.conversationId,
                });
                const workIds: number[] = [];
                if (participation) {
                    const applied = await applyPublishedParticipationSettings({
                        db: tx,
                        userId,
                        lockedProjectId,
                        request: { conversationSlugId, ...participation },
                    });
                    workIds.push(...applied.workIds);
                }
                const setup = await applySetup({
                    db: tx,
                    userId,
                    request,
                    voteBuffer,
                });
                workIds.push(...setup.workIds);
                if (
                    request.method === "gathering" &&
                    !activity.closed &&
                    (request.setup?.seeds?.length || request.setup?.admission)
                )
                    await requireUsableActivity({
                        tx,
                        conversationId: activity.conversationId,
                    });
                let refresh = setup.refresh;
                if (survey) {
                    const applied = await applyPublishedActivitySurvey({
                        ...scope,
                        survey,
                        preparedLanguage,
                        now: new Date(),
                    });
                    workIds.push(...applied.workIds);
                    refresh ||= applied.refresh;
                }
                // Schedule once from the final inputs, even when both sections changed.
                const conversation =
                    buildSurveyAnalysisRefreshContext(activity);
                const wake =
                    refresh &&
                    (await scheduleConversationAnalysisForSurveyChange({
                        db: tx,
                        conversation,
                    }));
                return {
                    workIds,
                    conversation: wake ? conversation : undefined,
                };
            }),
    });
    if ("success" in result)
        throw httpErrors.conflict("Seed statement changed");
    // Workers may observe the save only after the receipt and all sections commit.
    if (result.conversation)
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: result.conversation,
            valkey,
        });
    if (result.workIds.length)
        await scheduleTranslations([...new Set(result.workIds)]);
    return { saved: true } as const;
}
