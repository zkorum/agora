import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationContentTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    projectContentTable,
    projectTable,
    projectTranslationTargetLanguageTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { ConversationMultilingualSetting } from "@/shared/types/zod.js";
import { getLanguagePreferences, readSpokenLanguages } from "./language.js";
import { getProjectLanguageSettings } from "./projectAccess.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    isTranslationAllowedForTarget,
    normalizeInheritedConversationMultilingualSettings,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";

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
        const rows = await database
            .select({
                dynamicTranslationEnabled:
                    conversationTable.dynamicTranslationEnabled,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                projectId: conversationTable.projectId,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                targetLanguageCode:
                    conversationTranslationTargetLanguageTable.languageCode,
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
                conversationTranslationTargetLanguageTable,
                and(
                    eq(
                        conversationTranslationTargetLanguageTable.conversationId,
                        conversationTable.id,
                    ),
                    isNull(
                        conversationTranslationTargetLanguageTable.deletedAt,
                    ),
                ),
            )
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    expectedProjectId === undefined
                        ? undefined
                        : eq(conversationTable.projectId, expectedProjectId),
                    eq(conversationTable.isImporting, false),
                    isNull(conversationTable.deletedAt),
                    isNull(projectTable.deletedAt),
                ),
            )
            .orderBy(asc(conversationTranslationTargetLanguageTable.id));
        const firstRow = rows.at(0);
        if (firstRow === undefined) {
            throw httpErrors.notFound("Content translation subject not found");
        }

        const inheritedLanguageSettings =
            firstRow.languageSettingsSource === "project_inherited"
                ? await getProjectLanguageSettings({
                      db: database,
                      projectId: firstRow.projectId,
                  })
                : undefined;
        const multilingualSetting: ConversationMultilingualSetting =
            inheritedLanguageSettings !== undefined
                ? normalizeInheritedConversationMultilingualSettings({
                      languageSettings: inheritedLanguageSettings,
                  })
                : {
                      dynamicTranslationEnabled:
                          firstRow.dynamicTranslationEnabled,
                      additionalLanguageCodes: rows.flatMap((row) =>
                          row.targetLanguageCode === null
                              ? []
                              : [row.targetLanguageCode],
                      ),
                  };
        const detectedTargetLanguageCode = sourceLanguageToDisplayLanguage({
            sourceLanguageCode: firstRow.sourceLanguageCode,
        });
        const policy =
            inheritedLanguageSettings !== undefined
                ? getProjectTranslationTargetLanguagePolicy({
                      languageSettings: inheritedLanguageSettings,
                  })
                : getConversationOverrideTranslationTargetLanguagePolicy({
                      multilingualSettings: {
                          dynamicTranslationEnabled:
                              multilingualSetting.dynamicTranslationEnabled,
                          additionalLanguageCodes:
                              multilingualSetting.additionalLanguageCodes.filter(
                                  (languageCode) =>
                                      languageCode !==
                                      detectedTargetLanguageCode,
                              ),
                      },
                      detectedTargetLanguageCode,
                  });
        return {
            isAllowed: isTranslationAllowedForTarget({
                policy,
                targetLanguageCode,
            }),
            multilingualSetting,
        };
    }

    async function getContentTranslationAvailabilityForProject({
        database = db,
        projectSlug,
        targetLanguageCode,
        conversationSlugId,
    }: {
        database?: PostgresJsDatabase;
        projectSlug: string;
        targetLanguageCode: SupportedDisplayLanguageCodes;
        conversationSlugId?: string;
    }): Promise<{
        isAllowed: boolean;
        multilingualSetting: ConversationMultilingualSetting;
    }> {
        const rows = await database
            .select({
                projectId: projectTable.id,
                dynamicTranslationEnabled:
                    projectTable.dynamicTranslationEnabled,
                sourceLanguageCode: projectContentTable.sourceLanguageCode,
                targetLanguageCode:
                    projectTranslationTargetLanguageTable.languageCode,
            })
            .from(projectTable)
            .innerJoin(
                projectContentTable,
                eq(projectContentTable.id, projectTable.currentContentId),
            )
            .leftJoin(
                projectTranslationTargetLanguageTable,
                and(
                    eq(
                        projectTranslationTargetLanguageTable.projectId,
                        projectTable.id,
                    ),
                    isNull(projectTranslationTargetLanguageTable.deletedAt),
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    isNull(projectTable.deletedAt),
                    isNull(projectContentTable.deletedAt),
                ),
            )
            .orderBy(asc(projectTranslationTargetLanguageTable.id));
        const firstRow = rows.at(0);
        if (firstRow === undefined) {
            throw httpErrors.notFound("Content translation subject not found");
        }

        const multilingualSetting: ConversationMultilingualSetting = {
            dynamicTranslationEnabled: firstRow.dynamicTranslationEnabled,
            additionalLanguageCodes: rows.flatMap((row) =>
                row.targetLanguageCode === null ? [] : [row.targetLanguageCode],
            ),
        };
        const policy = getProjectTranslationTargetLanguagePolicy({
            languageSettings: {
                dynamicTranslationEnabled: firstRow.dynamicTranslationEnabled,
                defaultLanguageCode:
                    sourceLanguageToDisplayLanguage({
                        sourceLanguageCode: firstRow.sourceLanguageCode,
                    }) ?? getImplicitDefaultDisplayLanguage(),
                targetLanguageCodes:
                    multilingualSetting.additionalLanguageCodes,
            },
        });
        const isAllowed = isTranslationAllowedForTarget({
            policy,
            targetLanguageCode,
        });
        if (
            isAllowed ||
            conversationSlugId === undefined ||
            !firstRow.dynamicTranslationEnabled
        ) {
            return { isAllowed, multilingualSetting };
        }

        const conversationAvailability =
            await getContentTranslationAvailabilityForConversation({
                database,
                conversationSlugId,
                targetLanguageCode,
                expectedProjectId: firstRow.projectId,
            });
        return conversationAvailability.isAllowed
            ? conversationAvailability
            : { isAllowed: false, multilingualSetting };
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
        // Localized Svelte URLs choose the display language independently of
        // the saved Vue preference. Reading a report must not change either.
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
