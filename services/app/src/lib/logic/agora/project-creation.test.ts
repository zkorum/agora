import { describe, expect, test } from "vitest";

import {
  projectLanguageSettingsSchema,
  projectTargetLanguageLimit,
  projectTitleSchema,
} from "./project-creation.js";
import { getProjectBodyStatus } from "./project-rich-text.js";

test("project titles are trimmed and bounded", () => {
  expect(projectTitleSchema.parse("  Riverside  ")).toBe("Riverside");
  expect(projectTitleSchema.safeParse(" ").success).toBe(false);
  expect(projectTitleSchema.safeParse("a".repeat(151)).success).toBe(false);
});

test("counts visible description text separately from HTML bytes", () => {
  const body = `<p><strong>${"a".repeat(5000)}</strong></p>`;
  expect(getProjectBodyStatus(body).failure).toBeUndefined();
  expect(getProjectBodyStatus("a".repeat(5001)).failure).toBe(
    "plain_text_too_long",
  );
  expect(
    getProjectBodyStatus(`<p>${"<strong>a</strong>".repeat(4000)}</p>`).failure,
  ).toBe("html_too_long");
});

describe("project content language policy", () => {
  test("requires dynamic translation for additional languages on new projects", () => {
    expect(
      projectLanguageSettingsSchema.safeParse({
        dynamicTranslationEnabled: false,
        targetLanguageCodes: ["fr"],
      }).success,
    ).toBe(false);
  });

  test("uses the existing two-additional-language limit", () => {
    expect(projectTargetLanguageLimit).toBe(2);
    expect(
      projectLanguageSettingsSchema.safeParse({
        dynamicTranslationEnabled: true,
        targetLanguageCodes: ["en", "fr", "es"],
      }).success,
    ).toBe(false);
  });

  test("uses backend language codes, not interface locale spellings or Auto", () => {
    const parsed = projectLanguageSettingsSchema.parse({
      targetLanguageCodes: ["zh-Hans", "zh-Hant"],
      dynamicTranslationEnabled: true,
    });
    expect(parsed.targetLanguageCodes).toEqual(["zh-Hans", "zh-Hant"]);
    for (const codes of [["auto"], ["zh-hans"], ["fr", "fr"]]) {
      expect(
        projectLanguageSettingsSchema.safeParse({
          dynamicTranslationEnabled: true,
          targetLanguageCodes: codes,
        }).success,
      ).toBe(false);
    }
  });
});
