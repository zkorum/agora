import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { BaseLogger } from "pino";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { CONTENT_TRANSLATION_QUEUE_PRIORITIES } from "@/shared-backend/contentTranslationQueue.js";
import {
    contentTranslationWorkTable as work,
    conversationTable as conversation,
    conversationContentTable as content,
    conversationContentTranslationTable as translation,
    conversationTranslationTargetLanguageTable as conversationTarget,
    projectTable as project,
    projectContentTable as projectContent,
    projectContentTranslationTable as projectTranslation,
    projectTranslationTargetLanguageTable as projectTarget,
} from "@/shared-backend/schema.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import type {
    SupportedDisplayLanguageCodes,
    SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    fetchProjectContentSource,
    promoteTranslationWork,
    prepareContentTranslationWork,
    type TranslationWorkInput,
} from "./contentTranslation.js";
import { resolveManagementProject } from "./draftManagementAccess.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";
import { fetchConversationLink, resolveProjectLink } from "./projectLinks.js";
import { projectTranslationRevision } from "./readingTranslation.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    isTranslationAllowedForTarget,
    shouldTranslateContent,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";

type Request = z.infer<typeof Dto.participantTranslationRequest>;

const activeWork = { id: work.id, priorityRank: work.priorityRank };

function projectPolicy({
    dynamicTranslationEnabled,
    sourceLanguageCode,
    targets,
}: {
    dynamicTranslationEnabled: boolean;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    targets: { projectLanguage: SupportedDisplayLanguageCodes | null }[];
}) {
    return getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({ sourceLanguageCode }) ??
                getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes: targets.flatMap(({ projectLanguage }) =>
                projectLanguage === null ? [] : [projectLanguage],
            ),
        },
    });
}

// Keep link authorization separate. The remaining reads share its snapshot and
// only need revision/language metadata, not the activity's title or body.
async function readConversationTranslation({
    db,
    conversationId,
    sourceVersion,
    targetLanguageCode,
}: {
    db: PostgresTransaction;
    conversationId: number;
    sourceVersion: string;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}) {
    const rows = await db
        .select({
            contentId: content.id,
            publicId: content.publicId,
            sourceLanguageCode: content.sourceLanguageCode,
            sourceRawLanguageCode: content.sourceRawLanguageCode,
            settings: conversation.languageSettingsSource,
            enabled: conversation.dynamicTranslationEnabled,
            conversationLanguage: conversationTarget.languageCode,
            projectEnabled: project.dynamicTranslationEnabled,
            projectSource: projectContent.sourceLanguageCode,
            projectLanguage: projectTarget.languageCode,
            output: {
                id: translation.id,
                sourceLanguageCode: translation.sourceLanguageCode,
            },
            activeWork,
        })
        .from(conversation)
        .innerJoin(content, eq(content.id, conversation.currentContentId))
        .innerJoin(project, eq(project.id, conversation.projectId))
        .leftJoin(
            projectContent,
            eq(projectContent.id, project.currentContentId),
        )
        .leftJoin(
            projectTarget,
            and(
                eq(conversation.languageSettingsSource, "project_inherited"),
                eq(projectTarget.projectId, project.id),
                isNull(projectTarget.deletedAt),
            ),
        )
        .leftJoin(
            conversationTarget,
            and(
                eq(
                    conversation.languageSettingsSource,
                    "conversation_override",
                ),
                eq(conversationTarget.conversationId, conversation.id),
                isNull(conversationTarget.deletedAt),
            ),
        )
        .leftJoin(
            translation,
            and(
                eq(translation.conversationContentId, content.id),
                eq(translation.displayLanguageCode, targetLanguageCode),
            ),
        )
        .leftJoin(
            work,
            and(
                eq(work.sourceKind, "conversation"),
                eq(work.conversationContentId, content.id),
                eq(work.displayLanguageCode, targetLanguageCode),
                inArray(work.status, ["pending", "running"]),
            ),
        )
        .where(eq(conversation.id, conversationId));
    const source = rows.at(0);
    if (source?.publicId !== sourceVersion)
        throw httpErrors.conflict("Activity text changed");
    const detectedTargetLanguageCode = sourceLanguageToDisplayLanguage(source);
    const policy =
        source.settings === "project_inherited"
            ? projectPolicy({
                  dynamicTranslationEnabled: source.projectEnabled,
                  sourceLanguageCode: source.projectSource,
                  targets: rows,
              })
            : getConversationOverrideTranslationTargetLanguagePolicy({
                  detectedTargetLanguageCode,
                  multilingualSettings: {
                      dynamicTranslationEnabled: source.enabled,
                      additionalLanguageCodes: rows.flatMap(
                          ({ conversationLanguage }) =>
                              conversationLanguage === null ||
                              conversationLanguage ===
                                  detectedTargetLanguageCode
                                  ? []
                                  : [conversationLanguage],
                      ),
                  },
              });
    if (
        !isTranslationAllowedForTarget({ policy, targetLanguageCode }) ||
        !shouldTranslateContent({ ...source, targetLanguageCode })
    )
        throw httpErrors.conflict("Translation no longer available");
    if (
        source.output &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: source.output.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
    )
        return undefined;
    return {
        activeWork: source.activeWork,
        input: {
            sourceKind: "conversation",
            conversationId,
            sourceContentId: source.contentId,
            targetLanguageCode,
        } satisfies TranslationWorkInput,
    };
}

async function resolveTranslationWork({
    db,
    request: { subject, sourceVersion },
    targetLanguageCode,
    userId,
}: {
    db: PostgresTransaction;
    request: Request;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    userId: string | undefined;
}) {
    if (subject.kind === "conversation") {
        const link = await fetchConversationLink({ db, ...subject });
        if (
            !link ||
            (subject.publicSlug && link.publicSlug !== subject.publicSlug)
        )
            throw httpErrors.notFound("Activity not found");
        return await readConversationTranslation({
            db,
            conversationId: link.conversationId,
            sourceVersion,
            targetLanguageCode,
        });
    }

    const resolvedProject =
        subject.kind === "project"
            ? await resolveProjectLink({
                  db,
                  reference: subject.projectAddress,
              })
            : userId &&
              (await resolveManagementProject({
                  db,
                  userId,
                  projectSlugId: subject.projectSlugId,
              }));
    if (!resolvedProject) throw httpErrors.notFound("Project not found");
    const source = await fetchProjectContentSource({
        db,
        projectId: resolvedProject.projectId,
    });
    if (!source || projectTranslationRevision(source) !== sourceVersion)
        throw httpErrors.conflict("Project text changed");
    // Read the mutable project body only once for the revision check above.
    const rows = await db
        .select({
            projectLanguage: projectTarget.languageCode,
            output: {
                id: projectTranslation.id,
                sourceKind: projectTranslation.sourceKind,
                sourceLanguageCode: projectTranslation.sourceLanguageCode,
            },
            activeWork,
        })
        .from(projectContent)
        .leftJoin(
            projectTarget,
            and(
                eq(projectTarget.projectId, resolvedProject.projectId),
                isNull(projectTarget.deletedAt),
            ),
        )
        .leftJoin(
            projectTranslation,
            and(
                eq(projectTranslation.projectContentId, projectContent.id),
                eq(projectTranslation.displayLanguageCode, targetLanguageCode),
                isNull(projectTranslation.deletedAt),
            ),
        )
        .leftJoin(
            work,
            and(
                eq(work.sourceKind, "project"),
                eq(work.projectContentId, projectContent.id),
                eq(work.displayLanguageCode, targetLanguageCode),
                inArray(work.status, ["pending", "running"]),
            ),
        )
        .where(eq(projectContent.id, source.contentId));
    const row = rows.at(0);
    const policy = projectPolicy({ ...source, targets: rows });
    if (
        !row ||
        !isTranslationAllowedForTarget({ policy, targetLanguageCode }) ||
        !shouldTranslateContent({ ...source, targetLanguageCode })
    )
        throw httpErrors.conflict("Translation no longer available");
    if (
        row.output &&
        (row.output.sourceKind === "manual" ||
            translationSourceMatchesCurrentSource({
                translationSourceLanguageCode: row.output.sourceLanguageCode,
                currentSourceLanguageCode: source.sourceLanguageCode,
            }))
    )
        return undefined;
    return {
        activeWork: row.activeWork,
        input: {
            sourceKind: "project",
            conversationId: null,
            projectContentId: source.contentId,
            targetLanguageCode,
        } satisfies TranslationWorkInput,
    };
}

export async function requestParticipantTranslation({
    db,
    request,
    targetLanguageCode,
    userId,
    beforeQueue,
    enqueue,
    log,
}: Omit<Parameters<typeof resolveTranslationWork>[0], "db"> & {
    db: PostgresJsDatabase;
    beforeQueue: () => Promise<void>;
    enqueue: (workId: number) => Promise<void>;
    log: Pick<BaseLogger, "info">;
}): Promise<z.infer<typeof Dto.participantTranslationResponse>> {
    const prepare = (admitted: boolean) =>
        getPrimaryDatabase(db).transaction(
            async (tx) => {
                const resolved = await resolveTranslationWork({
                    db: tx,
                    request,
                    targetLanguageCode,
                    userId,
                });
                if (!resolved) return "available";
                const priority =
                    CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive;
                if (resolved.activeWork)
                    return await promoteTranslationWork({
                        db: tx,
                        work: resolved.activeWork,
                        priority,
                    });
                if (!admitted) return "needs_admission";
                // Repeatable read already protects the output check. A worker
                // changing this row forces a fresh snapshot in prepareWithRetry.
                return await prepareContentTranslationWork({
                    db: tx,
                    input: resolved.input,
                    now: new Date(),
                    priority,
                    log,
                });
            },
            { isolationLevel: "repeatable read" },
        );
    async function prepareWithRetry(admitted: boolean) {
        try {
            return await prepare(admitted);
        } catch (error) {
            const cause =
                (error instanceof Error ? error.cause : undefined) ?? error;
            if (
                typeof cause !== "object" ||
                cause === null ||
                !("code" in cause) ||
                cause.code !== "40001"
            )
                throw error;
            // Both promotion and creation can race on the durable work row.
            // Retry the snapshot without charging or verifying a token twice.
            return await prepare(admitted);
        }
    }
    let result = await prepareWithRetry(false);
    if (result === "needs_admission") {
        // Keep Siteverify and rate limiting outside the transaction. Recheck
        // access, source version and pending work in a fresh snapshot afterwards.
        await beforeQueue();
        result = await prepareWithRetry(true);
    }
    if (result === "available") return { status: "available" };
    if (typeof result === "object" && result.shouldQueue)
        await enqueue(result.workId);
    return { status: "pending" };
}
