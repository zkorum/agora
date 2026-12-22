import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { readConversationTranslationPolicy } from "./conversationTranslationPolicy.js";
import type { TranslationTargetLanguagePolicy } from "./translationLanguageSetting.js";

export function effectiveMultilingualSetting(
    policy: TranslationTargetLanguagePolicy,
) {
    return {
        dynamicTranslationEnabled: policy.dynamicTranslationEnabled,
        additionalLanguageCodes: policy.effectiveTargetLanguageCodes,
    };
}

type Setting = ReturnType<typeof effectiveMultilingualSetting>;

export const DEFAULT_CONVERSATION_MULTILINGUAL_SETTING: Setting = {
    additionalLanguageCodes: [],
    dynamicTranslationEnabled: false,
};

export async function getConversationMultilingualSetting({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<Setting> {
    const current = await readConversationTranslationPolicy({
        tx: db,
        conversationId,
    });
    return current
        ? effectiveMultilingualSetting(current.policy)
        : DEFAULT_CONVERSATION_MULTILINGUAL_SETTING;
}
