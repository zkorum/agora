import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    projectContentTable,
    projectTable,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { getLanguagePreferences, readSpokenLanguages } from "./language.js";
import { effectiveMultilingualSetting } from "./conversationMultilingual.js";
import { readConversationTranslationPolicy } from "./conversationTranslationPolicy.js";
import {
    projectTranslationPolicyFromSource,
    isTranslationAllowedForTarget,
    type TranslationTargetLanguagePolicy,
} from "./translationLanguageSetting.js";

function availability({
    policy,
    targetLanguageCode,
}: {
    policy: TranslationTargetLanguagePolicy;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}) {
    return {
        isAllowed: isTranslationAllowedForTarget({
            policy,
            targetLanguageCode,
        }),
        multilingualSetting: effectiveMultilingualSetting(policy),
    };
}

export function createContentTranslationAvailabilityService(
    db: PostgresJsDatabase,
) {
    async function getContentTranslationAvailabilityForConversation({
        database = db,
        conversationSlugId,
        targetLanguageCode,
        expectedProjectId,
    }: {
        database?: PostgresJsDatabase;
        conversationSlugId: string;
        targetLanguageCode: SupportedDisplayLanguageCodes;
        expectedProjectId?: number;
    }) {
        const current = await readConversationTranslationPolicy({
            tx: database,
            conversationSlugId,
            expectedProjectId,
        });
        if (!current)
            throw httpErrors.notFound("Content translation subject not found");
        return availability({ policy: current.policy, targetLanguageCode });
    }

    async function getContentTranslationAvailabilityForProject({
        database = db,
        projectSlug,
        targetLanguageCode,
    }: {
        database?: PostgresJsDatabase;
        projectSlug: string;
        targetLanguageCode: SupportedDisplayLanguageCodes;
    }) {
        const rows = await database
            .select({
                dynamicTranslationEnabled:
                    projectTable.dynamicTranslationEnabled,
                sourceLanguageCode: projectContentTable.sourceLanguageCode,
                targetLanguageCode: target.languageCode,
            })
            .from(projectTable)
            .innerJoin(
                projectContentTable,
                eq(projectContentTable.id, projectTable.currentContentId),
            )
            .leftJoin(
                target,
                and(
                    eq(target.projectId, projectTable.id),
                    isNull(target.deletedAt),
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    isNull(projectTable.deletedAt),
                    isNull(projectContentTable.deletedAt),
                ),
            )
            .orderBy(asc(target.id));
        const firstRow = rows.at(0);
        if (!firstRow)
            throw httpErrors.notFound("Content translation subject not found");
        const policy = projectTranslationPolicyFromSource({
            ...firstRow,
            targetLanguageCodes: rows.flatMap((row) =>
                row.targetLanguageCode === null ? [] : [row.targetLanguageCode],
            ),
        });
        return availability({ policy, targetLanguageCode });
    }

    async function getPreferredContentTranslationAvailabilityForConversation({
        database = db,
        conversationSlugId,
        displayLanguage,
    }: {
        database?: PostgresJsDatabase;
        conversationSlugId: string;
        displayLanguage: SupportedDisplayLanguageCodes;
    }) {
        const availability =
            await getContentTranslationAvailabilityForConversation({
                database,
                conversationSlugId,
                targetLanguageCode: displayLanguage,
            });
        return {
            targetLanguageCode: displayLanguage,
            isAllowed: availability.isAllowed,
        };
    }

    async function getContentDisplayLanguagePreferences({
        database = db,
        personalizationUserId,
        headerDisplayLanguage,
        displayLanguageSource = "account",
    }: {
        database?: PostgresJsDatabase;
        personalizationUserId: string | undefined;
        headerDisplayLanguage: SupportedDisplayLanguageCodes;
        displayLanguageSource?: "request" | "account";
    }) {
        if (personalizationUserId === undefined)
            return {
                displayLanguage: headerDisplayLanguage,
                spokenLanguages: [headerDisplayLanguage],
            };
        if (displayLanguageSource === "request")
            return {
                displayLanguage: headerDisplayLanguage,
                spokenLanguages: await readSpokenLanguages({
                    db: database,
                    userId: personalizationUserId,
                }),
            };
        return await getLanguagePreferences({
            db: database,
            userId: personalizationUserId,
            request: { currentDisplayLanguage: headerDisplayLanguage },
        });
    }

    async function getDisplayContentPreferencesForConversation({
        database = db,
        conversationSlugId,
        ...reader
    }: Parameters<typeof getContentDisplayLanguagePreferences>[0] & {
        conversationSlugId: string;
    }) {
        const languagePreferences = await getContentDisplayLanguagePreferences({
            database,
            ...reader,
        });
        const availability =
            await getPreferredContentTranslationAvailabilityForConversation({
                database,
                conversationSlugId,
                displayLanguage: languagePreferences.displayLanguage,
            });
        return {
            displayLanguage: languagePreferences.displayLanguage,
            targetLanguage: languagePreferences.displayLanguage,
            spokenLanguages: languagePreferences.spokenLanguages,
            translationAllowed: availability.isAllowed,
        };
    }

    return {
        getContentTranslationAvailabilityForConversation,
        getContentTranslationAvailabilityForProject,
        getPreferredContentTranslationAvailabilityForConversation,
        getContentDisplayLanguagePreferences,
        getDisplayContentPreferencesForConversation,
    };
}
