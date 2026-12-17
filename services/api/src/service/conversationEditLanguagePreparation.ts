import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import {
    conversationContentTable,
    conversationModerationTable,
    conversationTable,
    projectTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import type {
    UpdateConversationRequest,
    UpdateConversationResponse,
} from "@/shared/types/dto.js";
import type { SurveyConfig } from "@/shared/types/zod.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { htmlToCountedText } from "@/shared/richText.js";
import {
    buildContentBlockLanguageDetectionCorpus,
    buildSurveyLanguageDetectionCorpus,
    loadCurrentConversationOwnedLanguageSources,
    type ContentLanguageMetadataResolver,
} from "./contentLanguageMetadata.js";
import {
    buildConversationLanguageDetectionCorpus,
    buildGoogleConversationLanguageDetectionCorpus,
} from "./conversationLanguage.js";
import {
    getSeedOpinionChangeLanguageInputs,
    prepareSeedOpinionChanges,
} from "./conversationSeedOpinionChanges.js";
import { createPreparedContentLanguageMetadata } from "./preparedContentLanguageMetadata.js";
import {
    getProjectCapabilitiesById,
    getProjectLanguageSettings,
} from "./projectAccess.js";
import type { NormalizedUserRichText } from "./richText.js";
import { getSurveyConfigForConversation } from "./survey.js";
import type { VoteBuffer } from "./voteBuffer.js";
import { prepareQvItemUpdate, type NormalizedQvItemUpdate } from "./qvItems.js";

// Use the same selection for unlocked language detection and the authoritative
// post-lock read. An absent intent is the legacy full-form contract.
export function resolveConversationEditContent({
    data,
    submittedBody,
    current,
}: {
    data: UpdateConversationRequest;
    submittedBody: NormalizedUserRichText | undefined;
    current: {
        title: string;
        body: string | null;
        bodyPlainText: string | null;
        languageSettingsSource: UpdateConversationRequest["languageSettingsSource"];
        dynamicTranslationEnabled: boolean;
    };
}) {
    const preserveBody = data.editIntent?.body === false;
    const preserveLanguages = data.editIntent?.languages === false;
    const title =
        data.editIntent?.title === false
            ? current.title
            : data.conversationTitle;
    const body = preserveBody
        ? toUnionUndefined(current.body)
        : submittedBody?.html;
    return {
        title,
        body,
        bodyPlainText: preserveBody
            ? (current.bodyPlainText ?? htmlToCountedText(body ?? ""))
            : (submittedBody?.plainText ?? ""),
        contentChanged:
            title !== current.title || body !== toUnionUndefined(current.body),
        languageSettingsSource: preserveLanguages
            ? current.languageSettingsSource
            : data.languageSettingsSource,
        overrideDynamicTranslationEnabled: preserveLanguages
            ? current.dynamicTranslationEnabled
            : data.multilingualSetting.dynamicTranslationEnabled,
    };
}

export function buildConversationEditLanguageInput({
    title,
    bodyPlainText,
    surveyConfig,
}: {
    title: string;
    bodyPlainText: string;
    surveyConfig: SurveyConfig | null;
}): { text: string; googleText: string } {
    return {
        text: buildContentBlockLanguageDetectionCorpus({
            conversationCorpus: buildConversationLanguageDetectionCorpus({
                conversationTitle: title,
                bodyPlainText,
            }),
            surveyConfig,
        }),
        googleText: buildGoogleConversationLanguageDetectionCorpus({
            conversationTitle: title,
            bodyPlainText,
            supplementalPlainText: buildSurveyLanguageDetectionCorpus({
                surveyConfig,
            }),
        }),
    };
}

export async function prepareConversationEditLanguages({
    db,
    userId,
    data,
    destinationProjectId,
    normalizedSeeds,
    submittedBody,
    googleCloudCredentials,
    voteBuffer,
    qvItemUpdate,
}: {
    db: PostgresJsDatabase;
    userId: string;
    data: UpdateConversationRequest;
    destinationProjectId: number | undefined;
    normalizedSeeds: readonly NormalizedUserRichText[];
    submittedBody: NormalizedUserRichText | undefined;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    voteBuffer: VoteBuffer | undefined;
    qvItemUpdate: NormalizedQvItemUpdate | undefined;
}): Promise<
    | {
          success: true;
          resolveLanguageMetadata: ContentLanguageMetadataResolver;
      }
    | Extract<UpdateConversationResponse, { success: false }>
> {
    const language = createPreparedContentLanguageMetadata({
        googleCloudCredentials,
    });
    const ready = {
        success: true,
        resolveLanguageMetadata: language.resolve,
    } as const;
    if (googleCloudCredentials === undefined) return ready;

    // This is an unlocked writer-side preflight. The write transaction repeats
    // authorization, revision, moderation, and vote checks.
    const source = (
        await db
            .select({
                id: conversationTable.id,
                projectId: conversationTable.projectId,
                projectSlug: projectTable.slug,
                conversationType: conversationTable.conversationType,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                bodyPlainText: conversationContentTable.bodyPlainText,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                dynamicTranslationEnabled:
                    conversationTable.dynamicTranslationEnabled,
                isImporting: conversationTable.isImporting,
                isClosed: conversationTable.isClosed,
                creditVotingConfigId: conversationTable.creditVotingConfigId,
                externalSourceConfig:
                    rankingConversationConfigTable.externalSourceConfig,
                moderationAction: conversationModerationTable.moderationAction,
            })
            .from(conversationTable)
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .leftJoin(
                rankingConversationConfigTable,
                eq(
                    rankingConversationConfigTable.id,
                    conversationTable.rankingConfigId,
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
            .where(
                and(
                    eq(conversationTable.slugId, data.conversationSlugId),
                    isNull(projectTable.deletedAt),
                ),
            )
    ).at(0);
    if (source === undefined) return { success: false, reason: "not_found" };
    const targetProjectId = destinationProjectId ?? source.projectId;
    const projectChanged = targetProjectId !== source.projectId;
    const capabilities = await getProjectCapabilitiesById({
        db,
        userId,
        projectIds: [...new Set([source.projectId, targetProjectId])],
        requestedCapabilities: ["conversation_edit", "conversation_create"],
    });
    if (capabilities.get(source.projectId)?.has("conversation_edit") !== true)
        return { success: false, reason: "not_author" };
    if (
        projectChanged &&
        (!capabilities.get(targetProjectId)?.has("conversation_edit") ||
            !capabilities.get(targetProjectId)?.has("conversation_create"))
    )
        return { success: false, reason: "missing_project_capability" };
    if (source.moderationAction === "lock")
        return { success: false, reason: "conversation_locked" };
    if (
        data.projectChange !== undefined &&
        data.projectChange.expectedProjectSlug !== source.projectSlug
    )
        return { success: false, reason: "project_assignment_changed" };

    const content = resolveConversationEditContent({
        data,
        submittedBody,
        current: source,
    });
    const dynamicTranslationRequested =
        content.languageSettingsSource === "project_inherited"
            ? (
                  await getProjectLanguageSettings({
                      db,
                      projectId: targetProjectId,
                  })
              ).dynamicTranslationEnabled
            : content.overrideDynamicTranslationEnabled;
    if (!dynamicTranslationRequested) return ready;

    const changes = data.seedOpinionChanges ?? [];
    if (
        (changes.length > 0 || normalizedSeeds.length > 0) &&
        (source.isImporting ||
            source.externalSourceConfig !== null ||
            source.creditVotingConfigId !== null)
    )
        return { success: false, reason: "seed_opinions_not_allowed" };
    const seedChanges = await prepareSeedOpinionChanges({
        db,
        conversationId: source.id,
        conversationType: source.conversationType,
        changes,
        voteBuffer,
        lockTargets: false,
    });
    if (!seedChanges.success) return seedChanges;
    const inputs: { text: string; googleText?: string }[] = [
        ...normalizedSeeds.map((opinion) => ({ text: opinion.plainText })),
        ...getSeedOpinionChangeLanguageInputs(seedChanges.changes),
    ];
    if (qvItemUpdate !== undefined) {
        if (source.creditVotingConfigId === null)
            return { success: false, reason: "seed_opinions_not_allowed" };
        const qvChanges = await prepareQvItemUpdate({
            db,
            conversationId: source.id,
            configId: source.creditVotingConfigId,
            isClosed: source.isClosed,
            update: qvItemUpdate,
            lockConfig: false,
        });
        if (!qvChanges.success) return qvChanges;
        for (const change of qvChanges.changes) {
            if (change.action !== "delete")
                inputs.push({ text: change.content.document.contentPlainText });
        }
    }
    const { contentChanged } = content;
    if (contentChanged || data.surveyConfig !== undefined) {
        const effectiveSurvey =
            data.surveyConfig === undefined
                ? ((await getSurveyConfigForConversation({
                      db,
                      conversationId: source.id,
                  })) ?? null)
                : data.surveyConfig;
        inputs.push(
            buildConversationEditLanguageInput({
                title: content.title,
                bodyPlainText: content.bodyPlainText,
                surveyConfig: effectiveSurvey,
            }),
        );
    }
    if (
        !contentChanged &&
        !source.dynamicTranslationEnabled &&
        data.surveyConfig === undefined
    ) {
        const owned = await loadCurrentConversationOwnedLanguageSources({
            db,
            conversationId: source.id,
        });
        if (owned === undefined) return { success: false, reason: "not_found" };
        const replaced = new Set(
            seedChanges.changes.map((change) => change.target.slugId),
        );
        inputs.push(
            owned.blockInput,
            ...owned.seedOpinions
                .filter((opinion) => !replaced.has(opinion.slugId))
                .map((opinion) => ({ text: opinion.text })),
        );
    }
    await language.prepare(inputs);
    return ready;
}
