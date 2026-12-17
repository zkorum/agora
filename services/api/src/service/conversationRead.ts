import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { GetConversationResponse } from "@/shared/types/dto.js";
import { readExistingConversationContent } from "./contentTranslation.js";
import { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { toInitialConversationDisplayContent } from "./conversationContent.js";
import { getConversationImportAccessState } from "./conversationImport/index.js";
import { fetchPostBySlugId } from "./post.js";

export async function readConversation({
    db,
    conversationSlugId,
    userId,
    headerDisplayLanguage,
    baseImageServiceUrl,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string | undefined;
    headerDisplayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
}): Promise<GetConversationResponse> {
    const access = await getConversationImportAccessState({
        db,
        conversationSlugId,
        userId,
    });
    if (access.status === "importing") return access;
    if (access.status !== "ready") {
        throw httpErrors.notFound("Conversation not found");
    }

    const translation = createContentTranslationAvailabilityService(db);
    const { displayLanguage, spokenLanguages } =
        await translation.getContentDisplayLanguagePreferences({
            personalizationUserId: userId,
            headerDisplayLanguage,
        });
    const { metadata, interaction } = await fetchPostBySlugId({
        db,
        conversationSlugId,
        personalizedUserId: userId,
        baseImageServiceUrl,
        currentDisplayLanguage: displayLanguage,
    });
    const { isAllowed, targetLanguageCode } =
        await translation.getPreferredContentTranslationAvailabilityForConversation(
            {
                conversationSlugId,
                displayLanguage,
            },
        );
    const localized = await readExistingConversationContent({
        db,
        conversationSlugId,
        targetLanguageCode,
    });
    if (!localized) {
        throw httpErrors.notFound("Conversation content not found");
    }
    return {
        status: "ready",
        conversationData: { metadata, interaction },
        displayContent: toInitialConversationDisplayContent({
            content: localized.content,
            translationAllowed: isAllowed,
            displayLanguage,
            spokenLanguages,
        }),
    };
}
