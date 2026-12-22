import type { ConversationMultilingualSetting } from "src/shared/types/zod";
import { describe, expect, it } from "vitest";

import {
  removeConversationAdditionalLanguage,
  setConversationDynamicTranslation,
} from "./conversationMultilingualSetting";

const setting: ConversationMultilingualSetting = {
  dynamicTranslationEnabled: true,
  additionalLanguageCodes: ["fr", "es"],
};

describe("conversation multilingual settings", () => {
  it("updates dynamic translation without mutating the input", () => {
    const updated = setConversationDynamicTranslation({
      setting,
      enabled: false,
    });

    expect(updated.dynamicTranslationEnabled).toBe(false);
    expect(setting.dynamicTranslationEnabled).toBe(true);
    expect(
      setConversationDynamicTranslation({ setting, enabled: true })
    ).toBe(setting);
  });

  it("removes an additional language without mutating the input", () => {
    const updated = removeConversationAdditionalLanguage({
      setting,
      languageCode: "fr",
    });

    expect(updated.additionalLanguageCodes).toEqual(["es"]);
    expect(setting.additionalLanguageCodes).toEqual(["fr", "es"]);
    expect(
      removeConversationAdditionalLanguage({ setting, languageCode: "ja" })
    ).toBe(setting);
  });
});
