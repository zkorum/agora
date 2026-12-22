import { httpErrors } from "@fastify/sensible";
import { and, eq } from "drizzle-orm";
import { conversationTable } from "@/shared-backend/schema.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { wakeTranslationWorker } from "./translationWakeup.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    CreateNewConversationResponse,
    UpdateConversationRequest,
    UpdateConversationResponse,
} from "@/shared/types/dto.js";
import type { createComparisonGitHubAccess } from "./comparisonGitHubAccess.js";
import { getLanguagePreferences } from "./language.js";
import {
    requireConversationCapabilityBySlug,
    requireConversationDestination,
} from "./organizationAuthorization.js";
import {
    createNewPost,
    normalizeCreateConversationRichText,
    tryFlushVotes,
    type ClaimDraftPublication,
} from "./post.js";
import { updateConversation } from "./postEdit.js";
import { savePublishedActivity } from "./publishedActivitySave.js";
import { savePublishedParticipationSettings } from "./publishedParticipationSettings.js";
import { savePublishedComparisonSetup } from "./publishedComparisonSetup.js";
import { savePublishedMappingSetup } from "./publishedMappingSetup.js";
import {
    savePublishedActivityContent,
    savePublishedMappingTitle,
} from "./publishedMappingTitle.js";
import {
    canConfigureConversationEmailUpdatesForOrganization,
    getProjectLanguageSettings,
    resolveConversationCreateTargetResult,
} from "./projectAccess.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import { type InheritableProjectLanguageSettingsInput } from "./translationLanguageSetting.js";
import type { ValkeyRef } from "./valkeyRef.js";
import type { VoteBuffer } from "./voteBuffer.js";
import type { ConversationCreationInput } from "./conversationDraftContent.js";

export function createConversationWriteService({
    db,
    googleCloudCredentials,
    valkeyRef,
    realtimeSSEManager,
    voteBuffer,
    assertComparisonGitHubAllowed,
    enqueueTranslationWork,
}: {
    db: PostgresJsDatabase;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    valkeyRef: ValkeyRef;
    realtimeSSEManager: RealtimeSSEManager;
    voteBuffer: VoteBuffer;
    assertComparisonGitHubAllowed: ReturnType<
        typeof createComparisonGitHubAccess
    >["assertComparisonGitHubAllowed"];
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}) {
    const scheduleTranslations = (workIds: number[]) =>
        wakeTranslationWorker({ workIds, enqueueTranslationWork });

    async function create({
        request,
        userId,
        displayLanguage,
        draft,
    }: {
        request: ConversationCreationInput;
        userId: string;
        displayLanguage: SupportedDisplayLanguageCodes;
        draft?: {
            target: { projectId: number; organizationId: number };
            claim: ClaimDraftPublication;
            polisSourceSlugId: string | undefined;
            linkedItemCount: number;
            projectLanguageSettings: InheritableProjectLanguageSettingsInput;
        };
    }): Promise<CreateNewConversationResponse> {
        const normalized = normalizeCreateConversationRichText(request);
        if (!normalized.success) return normalized;

        if (
            request.conversationType === "prioritizing" &&
            request.prioritizationType === "comparisons" &&
            request.externalSourceConfig != null
        ) {
            assertComparisonGitHubAllowed({
                userId,
                postAsOrganization: request.postAsOrganization,
            });
        }
        const createTargetResult =
            draft === undefined
                ? await resolveConversationCreateTargetResult({
                      db,
                      userId,
                      postAsOrganizationSlug: request.postAsOrganization,
                      projectSlug: request.projectSlug,
                      autoProvisionedDefaultLanguage: displayLanguage,
                  })
                : { success: true as const, target: draft.target };
        if (!createTargetResult.success) {
            return {
                success: false,
                failure: {
                    target: "project",
                    reason: createTargetResult.reason,
                },
            };
        }
        const { target } = createTargetResult;
        const projectLanguageSettings =
            draft?.projectLanguageSettings ??
            (await getProjectLanguageSettings({
                db: getPrimaryDatabase(db),
                projectId: target.projectId,
            }));
        async function requireConfigurationAccess(
            reader: PostgresJsDatabase,
        ): Promise<void> {
            if (
                request.conversationEmailUpdateEnabledOverride !== undefined &&
                !(await canConfigureConversationEmailUpdatesForOrganization({
                    db: reader,
                    userId,
                    organizationId: target.organizationId,
                }))
            ) {
                throw httpErrors.forbidden(
                    "Missing conversation_email_update access",
                );
            }
        }
        await requireConfigurationAccess(getPrimaryDatabase(db));
        if (draft?.polisSourceSlugId !== undefined) {
            const sources = await getPrimaryDatabase(db)
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(
                    and(
                        eq(conversationTable.slugId, draft.polisSourceSlugId),
                        eq(conversationTable.projectId, target.projectId),
                        eq(conversationTable.conversationType, "polis"),
                    ),
                );
            const source = sources.at(0);
            if (source)
                await tryFlushVotes({
                    voteBuffer,
                    sourceConversationId: source.id,
                });
        }

        const result = await createNewPost({
            db,
            request,
            normalizedRichText: normalized.content,
            authorId: userId,
            createTarget: target,
            autoProvisionedDefaultLanguage: displayLanguage,
            isImporting: false,
            googleCloudCredentials,
            valkey: valkeyRef.current,
            voteBuffer,
            linkedItemCount: draft?.linkedItemCount,
            claimDraftPublication:
                draft === undefined
                    ? undefined
                    : async (tx) => {
                          const claim = await draft.claim(tx);
                          // Email-update access can change during preparation.
                          if (claim.kind === "publish")
                              await requireConfigurationAccess(tx);
                          return claim;
                      },
            preparedProjectLanguageSettings: projectLanguageSettings,
        });
        if (!result.success) return result;
        if (result.publication === "created") {
            await scheduleTranslations(result.eagerContentTranslationWorkIds);
            realtimeSSEManager.broadcastToAllExcept({
                event: "new_conversation",
                data: { timestamp: Date.now() },
                excludeUserId: userId,
            });
        }
        return { success: true, conversationSlugId: result.conversationSlugId };
    }

    async function update({
        request,
        userId,
        displayLanguage,
    }: {
        request: UpdateConversationRequest;
        userId: string;
        displayLanguage: SupportedDisplayLanguageCodes;
    }): Promise<UpdateConversationResponse> {
        const { conversationSlugId } = request;
        await requireConversationCapabilityBySlug({
            db,
            userId,
            conversationSlugId,
            capability: "conversation_edit",
        });
        if (request.projectChange !== undefined) {
            await requireConversationDestination({
                db,
                userId,
                target: request.projectChange.target,
            });
        }
        if (request.conversationEmailUpdateEnabledOverride !== undefined) {
            await requireConversationCapabilityBySlug({
                db,
                userId,
                conversationSlugId,
                capability: "conversation_email_update",
            });
        }
        const preferences = (request.seedOpinionChanges ?? []).some(
            (change) => change.action === "edit",
        )
            ? await getLanguagePreferences({
                  db,
                  userId,
                  request: { currentDisplayLanguage: displayLanguage },
              })
            : undefined;
        const result = await updateConversation({
            db,
            userId,
            realtimeSSEManager,
            googleCloudCredentials,
            valkey: valkeyRef.current,
            data: request,
            voteBuffer,
            displayContentViewerPreferences:
                preferences === undefined
                    ? undefined
                    : {
                          viewerUserId: userId,
                          displayLanguage: preferences.displayLanguage,
                          spokenLanguages: preferences.spokenLanguages,
                      },
        });
        if (!result.success) return result;
        await scheduleTranslations(result.eagerContentTranslationWorkIds);
        // Preserve the route's existing response projection, not all edit internals.
        return {
            success: true,
            addedSeedOpinions: result.addedSeedOpinions,
            participantStatements: result.participantStatements,
            addedOpinions: result.addedOpinions,
            updatedOpinions: result.updatedOpinions,
            projectAssignment: result.projectAssignment,
        };
    }

    async function saveMappingTitle({
        userId,
        conversationSlugId,
        conversationTitle,
    }: {
        userId: string;
        conversationSlugId: string;
        conversationTitle: string;
    }) {
        const result = await savePublishedMappingTitle({
            db,
            valkey: valkeyRef.current,
            userId,
            conversationSlugId,
            conversationTitle,
        });
        if (result.kind !== "saved") return result;
        await scheduleTranslations(result.workIds);
        return {
            kind: result.kind,
            conversationTitle: result.conversationTitle,
        };
    }

    function contentEditor(method: "qv" | "gathering" | "comparisons") {
        return async ({
            conversationBody,
            ...input
        }: {
            userId: string;
            conversationSlugId: string;
            conversationTitle: string;
            conversationBody: string | null;
            expectedSourceVersion: string;
        }) => {
            const result = await savePublishedActivityContent({
                ...input,
                db,
                body: conversationBody,
                method,
            });
            if (result.kind !== "saved") return result;
            await scheduleTranslations(result.workIds);
            return {
                kind: result.kind,
                conversationTitle: result.conversationTitle,
            };
        };
    }

    return {
        create,
        update,
        saveMappingTitle,
        saveQvContent: contentEditor("qv"),
        saveGatheringContent: contentEditor("gathering"),
        saveComparisonContent: contentEditor("comparisons"),
        savePublishedActivity: (
            input: Pick<
                Parameters<typeof savePublishedActivity>[0],
                "userId" | "request"
            >,
        ) =>
            savePublishedActivity({
                ...input,
                db,
                voteBuffer,
                valkey: valkeyRef.current,
                scheduleTranslations,
            }),
        saveSettings: ({
            userId,
            request,
        }: Pick<
            Parameters<typeof savePublishedParticipationSettings>[0],
            "userId" | "request"
        >) =>
            savePublishedParticipationSettings({
                db,
                userId,
                request,
            }),
        saveMappingSetup: ({
            userId,
            request,
        }: Pick<
            Parameters<typeof savePublishedMappingSetup>[0],
            "userId" | "request"
        >) =>
            savePublishedMappingSetup({
                db,
                userId,
                request,
                voteBuffer,
                valkey: valkeyRef.current,
                scheduleTranslations,
            }),
        saveComparisonSetup: ({
            userId,
            request,
        }: Pick<
            Parameters<typeof savePublishedComparisonSetup>[0],
            "userId" | "request"
        >) =>
            savePublishedComparisonSetup({
                db,
                userId,
                request,
                valkey: valkeyRef.current,
                scheduleTranslations,
            }),
    };
}
