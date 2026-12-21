import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { log } from "@/app.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import { enqueueConversationForMathWork } from "@/shared-backend/analysisScheduler.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { htmlToCountedText } from "@/shared/richText.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationModerationTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    contentLanguageMetadataUpdateValues,
    resolveContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import {
    createEagerContentTranslationWorkForKnownConversation,
    resolveConversationTranslationTargetLanguagePolicy,
} from "./contentTranslation.js";
import { buildConversationEditLanguageInput } from "./conversationEditLanguagePreparation.js";
import { effectiveConversationIndexing } from "./conversationDiscovery.js";
import {
    getConversationMultilingualSetting,
    upsertConversationMultilingualSetting,
} from "./conversationMultilingual.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import { canAccessProject, publishedSource } from "./draftManagementAccess.js";
import { getSurveyConfigForConversation } from "./survey.js";
import { normalizeUserRichTextInput } from "./richText.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getManualMultilingualSettingsFromEffectiveTargets,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
    method?: "polis" | "qv" | "gathering" | "comparisons";
}

export function managedActivity({ db, userId, conversationSlugId, method = "polis" }: Scope) {
    return and(
        eq(conversationTable.slugId, conversationSlugId),
        method === "qv" || method === "comparisons"
            ? eq(conversationTable.prioritizationType, method)
            : eq(conversationTable.conversationType, method),
        publishedSource,
        canAccessProject({
            db,
            userId,
            roles: organizationRolesWithCapability("conversation_edit"),
        }),
    );
}

export async function readPublishedMappingTitleTarget(scope: Scope) {
    const { db } = scope;
    const row = (
        await db
            .select({
                conversationId: conversationTable.id,
                projectId: projectTable.id,
                projectSlugId: projectTable.slugId,
                conversationTitle: conversationContentTable.title,
                conversationBody: conversationContentTable.body,
                contentId: conversationContentTable.id,
                isClosed: conversationTable.isClosed,
                isIndexed: effectiveConversationIndexing(),
                sourceVersion: conversationContentTable.publicId,
                bodyPlainText: conversationContentTable.bodyPlainText,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                sourceRawLanguageCode: conversationContentTable.sourceRawLanguageCode,
                sourceLanguageProvider: conversationContentTable.sourceLanguageProvider,
                sourceLanguageConfidence: conversationContentTable.sourceLanguageConfidence,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                dynamicTranslationEnabled:
                    conversationTable.dynamicTranslationEnabled,
                moderationAction: conversationModerationTable.moderationAction,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .leftJoin(
                conversationModerationTable,
                and(
                    eq(
                        conversationModerationTable.conversationId,
                        conversationTable.id,
                    ),
                    isNull(conversationModerationTable.deletedAt),
                ),
            )
            .where(managedActivity(scope))
    ).at(0);
    if (!row) return;
    const titleEditing: "allowed" | "locked" =
        row.moderationAction === "lock" ? "locked" : "allowed";
    return { ...row, titleEditing };
}

export async function savePublishedMappingTitle(
    params: Omit<Scope, "method"> & { conversationTitle: string; valkey?: Valkey },
) {
    const { valkey, ...scope } = params;
    const { result, schedule } = await getPrimaryDatabase(scope.db).transaction(async (tx) => {
        const result = await savePublishedActivityContent({ ...scope, db: tx, method: "polis" });
        const schedule = result.kind === "saved" && result.changedConversationId !== undefined
            ? await scheduleConversationAnalysisRefresh({
                  db: tx,
                  conversationId: result.changedConversationId,
                  log,
                  queueStrategy: "caller_will_enqueue",
              })
            : undefined;
        return { result, schedule };
    });
    if (schedule) enqueueConversationForMathWork({ valkey, schedule, log });
    return result;
}

export async function savePublishedActivityContent({
    db,
    userId,
    conversationSlugId,
    conversationTitle,
    method,
    body,
    expectedSourceVersion,
    snapshotWithSeedChanges = false,
}: Scope & { conversationTitle: string; body?: string | null; expectedSourceVersion?: string; snapshotWithSeedChanges?: boolean }) {
    const normalized = typeof body === "string"
        ? normalizeUserRichTextInput({ html: body, validationMode: "conversation" })
        : undefined;
    if (normalized && !normalized.success) throw httpErrors.badRequest(normalized.reason);
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const scope = { db: tx, userId, conversationSlugId, method };
        const locked = (
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .where(managedActivity(scope))
                .for("update", { of: conversationTable })
        ).at(0);
        if (!locked) throw httpErrors.notFound();
        // After a lock wait, use a fresh view of the current content and permissions.
        const current = await readPublishedMappingTitleTarget(scope);
        if (!current) throw httpErrors.notFound();
        if (expectedSourceVersion !== undefined && current.sourceVersion !== expectedSourceVersion)
            throw httpErrors.conflict("Activity details changed");
        if (current.titleEditing !== "allowed")
            return { kind: current.titleEditing } as const;
        const conversationBody = body === undefined
            ? current.conversationBody
            : normalized?.content.html ?? null;
        const bodyPlainText = body === undefined
            ? current.bodyPlainText
            : normalized?.content.plainText ?? null;
        if (current.conversationTitle === conversationTitle && current.conversationBody === conversationBody) {
            const workIds: number[] = [];
            return { kind: "saved", conversationTitle, workIds, changedConversationId: undefined } as const;
        }

        const {
            conversationId,
            languageSettingsSource,
        } = current;
        const now = new Date();
        const surveyConfig = await getSurveyConfigForConversation({
            db: tx,
            conversationId,
        });
        const metadata = await resolveContentLanguageMetadata({
            ...buildConversationEditLanguageInput({
                title: conversationTitle,
                bodyPlainText:
                    bodyPlainText ?? htmlToCountedText(conversationBody ?? ""),
                surveyConfig: surveyConfig ?? null,
            }),
            // Language detection inside this transaction must not call a remote provider.
            googleCloudCredentials: undefined,
            useGoogleLanguageDetection: false,
        });
        const [content] = await tx
            .insert(conversationContentTable)
            .values({
                conversationId,
                title: conversationTitle,
                body: conversationBody,
                bodyPlainText,
                ...contentLanguageMetadataUpdateValues(metadata),
            })
            .returning({
                contentId: conversationContentTable.id,
                publicId: conversationContentTable.publicId,
            });
        await tx
            .update(conversationTable)
            .set({
                currentContentId: content.contentId,
                isEdited: true,
                updatedAt: now,
            })
            .where(eq(conversationTable.id, conversationId));
        if (method === "polis" && !snapshotWithSeedChanges) {
            await createConversationViewSnapshotsFromCurrentState({
                db: tx,
                conversationId,
                viewReason: "conversation_content_updated",
                emitCommentStatsRealtimeEvent: false,
            });
        }

        const conversationSource = {
            ...content,
            ...metadata,
            conversationId,
            conversationSlugId,
            projectId: current.projectId,
            languageSettingsSource,
            dynamicTranslationEnabled: current.dynamicTranslationEnabled,
            title: conversationTitle,
            body: conversationBody,
        };
        const oldDetectedLanguage = sourceLanguageToDisplayLanguage(current);
        const detectedTargetLanguageCode =
            sourceLanguageToDisplayLanguage(metadata);
        let targetLanguagePolicy;
        if (
            languageSettingsSource === "conversation_override" &&
            oldDetectedLanguage !== detectedTargetLanguageCode
        ) {
            const effectiveMultilingualSettings =
                await getConversationMultilingualSetting({
                    db: tx,
                    conversationId,
                });
            targetLanguagePolicy =
                getConversationOverrideTranslationTargetLanguagePolicy({
                    multilingualSettings:
                        getManualMultilingualSettingsFromEffectiveTargets({
                            effectiveMultilingualSettings,
                            detectedTargetLanguageCode: oldDetectedLanguage,
                        }),
                    detectedTargetLanguageCode,
                });
            await upsertConversationMultilingualSetting({
                db: tx,
                conversationId,
                setting: {
                    dynamicTranslationEnabled:
                        targetLanguagePolicy.dynamicTranslationEnabled,
                    additionalLanguageCodes:
                        targetLanguagePolicy.effectiveTargetLanguageCodes,
                },
                now,
            });
        } else {
            targetLanguagePolicy =
                await resolveConversationTranslationTargetLanguagePolicy({
                    db: tx,
                    source: conversationSource,
                });
        }
        const workIds = await createEagerContentTranslationWorkForKnownConversation({
                  db: tx,
                  conversationSource,
                  targetLanguagePolicy,
                  surveySources: [],
                  seedOpinionSources: [],
                  rankingItemSources: [],
                  now,
                  log,
              });
        return { kind: "saved", conversationTitle, workIds, changedConversationId: conversationId } as const;
    });
}
