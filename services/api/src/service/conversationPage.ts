import { httpErrors } from "@fastify/sensible";
import { requiresContributionApproval } from "./preModerationPolicy.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto } from "@/shared/types/dto.js";
import type { z } from "zod";
import { readSpokenLanguages } from "./language.js";
import { readExistingConversationContent } from "./contentTranslation.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { toInitialConversationDisplayContent } from "./conversationContent.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import {
    fetchConversationLink,
    resolveConversationLink,
} from "./projectLinks.js";
import { fetchConversationProjectContext } from "./projectPage.js";
import { readingTranslationControl } from "./readingTranslation.js";

export async function fetchBrandedConversationPage({
    db,
    conversationSlugId,
    publicSlug,
    displayLanguage,
    readerId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    publicSlug: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
}): Promise<z.infer<typeof Dto.brandedConversationResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const link = await resolveConversationLink({
                db: tx,
                conversationSlugId,
                publicSlug,
            });
            if (!link) throw httpErrors.notFound("Conversation not found");
            if (link.kind === "fallback")
                return { kind: "standalone", conversationSlugId };
            return {
                kind: "branded",
                conversation: await readConversationPage({
                    tx,
                    conversationSlugId,
                    readerId,
                    displayLanguage,
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function fetchConversationPage({
    db,
    conversationSlugId,
    displayLanguage,
    readerId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
}): Promise<z.infer<typeof Dto.fetchConversationPageResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) =>
            await readConversationPage({
                tx,
                conversationSlugId,
                readerId,
                displayLanguage,
            }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function readConversationPage({
    tx,
    conversationSlugId,
    displayLanguage,
    readerId,
}: {
    tx: PostgresJsDatabase;
    conversationSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    readerId?: string;
}): Promise<z.infer<typeof Dto.fetchConversationPageResponse>> {
    const conversation = await fetchConversationLink({
        db: tx,
        conversationSlugId,
    });
    if (conversation === undefined)
        throw httpErrors.notFound("Conversation not found");

    const { getPreferredContentTranslationAvailabilityForConversation } =
        createContentTranslationAvailabilityService(tx);
    const [settings, localizedContent, translation, project, spokenLanguages] =
        await Promise.all([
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
        preModerationEnabled:
            settings.presentation.conversationType === "prioritizing" &&
            settings.presentation.prioritizationType === "qv"
                ? false
                : await requiresContributionApproval({
                      tx,
                      conversationId: conversation.conversationId,
                  }),
        isClosed: conversation.isClosed,
        projectTitle:
            project?.translatedProjectTitle ?? project?.originalProjectTitle,
        publicProjectSlug: conversation.publicSlug ?? undefined,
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
