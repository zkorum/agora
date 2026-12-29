import { httpErrors } from "@fastify/sensible";
import { conversationParticipationPolicy } from "./preModerationPolicy.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto } from "@/shared/types/dto.js";
import { and, eq } from "drizzle-orm";
import {
    conversationLinkTable,
    conversationTable,
    conversationContentTable,
} from "@/shared-backend/schema.js";
import { publishedSource } from "./draftManagementAccess.js";
import type { z } from "zod";
import { readSpokenLanguages } from "./language.js";
import { readExistingConversationContent } from "./contentTranslation.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { toInitialConversationDisplayContent } from "./conversationContent.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import {
    type ConversationLink,
    resolveConversationLink,
} from "./projectLinks.js";
import {
    fetchConversationProjectContext,
    fetchResolvedBannerImage,
} from "./projectPage.js";
import { resolveProjectBannerGradient } from "./projectBannerGradient.js";
import { readingTranslationControl } from "./readingTranslation.js";

interface ConversationPageOptions {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export async function fetchBrandedConversationPage({
    db,
    conversationSlugId,
    publicSlug,
    ...options
}: ConversationPageOptions & { publicSlug: string }): Promise<
    z.infer<typeof Dto.brandedConversationResponse>
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const link = await resolveConversationLink({
                db: tx,
                conversationSlugId,
                publicSlug,
            });
            if (!link) throw httpErrors.notFound("Conversation not found");
            return {
                kind: "branded",
                conversation: await readConversationPage({
                    db: tx,
                    conversation: link.conversation,
                    ...options,
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function fetchConversationPage({
    db,
    conversationSlugId,
    ...options
}: ConversationPageOptions): Promise<
    z.infer<typeof Dto.fetchConversationPageResponse>
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const link = await resolveConversationLink({
                db: tx,
                conversationSlugId,
            });
            if (link?.kind !== "standalone")
                throw httpErrors.notFound("Conversation not found");
            return await readConversationPage({
                db: tx,
                conversation: link.conversation,
                ...options,
            });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function readConversationPage({
    db: tx,
    displayLanguage,
    readerId,
    baseImageServiceUrl,
    mediaOrigin,
    conversation,
}: Omit<ConversationPageOptions, "conversationSlugId"> & {
    conversation: ConversationLink;
}): Promise<z.infer<typeof Dto.fetchConversationPageResponse>> {
    const { conversationSlugId } = conversation;
    const { getPreferredContentTranslationAvailabilityForConversation } =
        createContentTranslationAvailabilityService(tx);
    const [
        settings,
        localizedContent,
        translation,
        project,
        spokenLanguages,
        policy,
        { url: bannerImageUrl },
        followUpConversations,
    ] = await Promise.all([
        fetchCurrentConversationTypeSettings({
            db: tx,
            conversationId: conversation.conversationId,
        }),
        readExistingConversationContent({
            db: tx,
            conversationSlugId,
            targetLanguageCode: displayLanguage,
        }),
        getPreferredContentTranslationAvailabilityForConversation({
            conversationSlugId,
            displayLanguage,
        }),
        fetchConversationProjectContext({
            db: tx,
            conversationSlugId,
            currentDisplayLanguage: displayLanguage,
        }),
        readerId ? readSpokenLanguages({ db: tx, userId: readerId }) : [],
        conversationParticipationPolicy({
            tx,
            conversationId: conversation.conversationId,
            readerId,
        }),
        fetchResolvedBannerImage({
            db: tx,
            project: conversation,
            languageCodes: [displayLanguage],
            baseImageServiceUrl,
            mediaOrigin,
        }),
        tx
            .select({
                conversationSlugId: conversationTable.slugId,
                conversationType: conversationTable.conversationType,
                title: conversationContentTable.title,
            })
            .from(conversationLinkTable)
            .innerJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    conversationLinkTable.targetConversationId,
                ),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .where(
                and(
                    eq(
                        conversationLinkTable.sourceConversationId,
                        conversation.conversationId,
                    ),
                    eq(conversationTable.projectId, conversation.projectId),
                    publishedSource,
                ),
            )
            .orderBy(conversationTable.createdAt, conversationTable.id),
    ]);
    if (localizedContent === undefined)
        throw httpErrors.notFound("Conversation not found");

    const displayContent = toInitialConversationDisplayContent({
        content: localizedContent.content,
        translationAllowed: translation.isAllowed,
        displayLanguage,
        spokenLanguages,
    });
    const alternate =
        displayContent.translationControl &&
        localizedContent.content.kind === "translatable"
            ? localizedContent.content.variants[
                  displayContent.translationControl.alternateMode
              ]
            : undefined;
    return {
        conversationSlugId,
        presentation: settings.presentation,
        participantStatements: settings.participantStatements,
        participationRestriction: policy.participationRestriction,
        preModerationEnabled:
            settings.presentation.conversationType === "prioritizing" &&
            settings.presentation.prioritizationType === "qv"
                ? false
                : policy.approvalRequired,
        isClosed: conversation.isClosed,
        linkedConversation: conversation.linkedConversation,
        followUpConversations,
        projectSlugId: conversation.projectSlugId,
        projectTitle:
            project?.translatedProjectTitle ??
            project?.originalProjectTitle ??
            conversation.projectTitle,
        publicProjectSlug: conversation.publicSlug ?? undefined,
        bannerImageUrl,
        bannerGradient: resolveProjectBannerGradient(conversation),
        displayContent,
        translation: readingTranslationControl({
            display: displayContent,
            sourceVersion: displayContent.sourceVersion,
            alternate: alternate && {
                title: alternate.title,
                bodyHtml: alternate.body,
            },
        }),
    };
}
