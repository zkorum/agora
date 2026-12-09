import type { RankingItemDisplayedContent } from "src/shared/types/zod";
import { describe, expect, it } from "vitest";

import {
  getRankingItemDisplayHtml,
  resolveRankingItemDisplayedContent,
} from "./rankingItemDisplayText";
import type { RankingItemContentTranslationPreview } from "./useContentTranslationPreview";

const original = { content: "<p>Original</p><p>Description</p>" };
const translated = { content: "<p>Traduit</p><p>Détails</p>" };
const displayContent = {
  sourceVersion: "00000000-0000-4000-8000-000000000001",
  status: "available",
  mode: "translated",
  content: translated,
  translationControl: {
    status: "completed",
    sourceLanguageLabel: "English",
    alternateMode: "original",
    canRequestAlternate: true,
  },
} satisfies RankingItemDisplayedContent;

const preview = {
  isAvailable: true,
  isLoadingInitialTranslation: false,
  mode: "original",
  sourceLanguageLabel: "English",
  translationStatus: "completed",
  originalContent: undefined,
  translatedContent: translated,
} satisfies RankingItemContentTranslationPreview;

describe("ranking item display", () => {
  it("carries the selected document and switch direction into downstream dialogs", () => {
    const result = resolveRankingItemDisplayedContent({
      displayContent,
      translationPreview: { ...preview, originalContent: original },
    });
    expect(getRankingItemDisplayHtml(result)).toBe(original.content);
    expect(result).toMatchObject({
      mode: "original",
      translationControl: { alternateMode: "translated" },
    });
  });

  it("does not present the translation as original while the original is loading", () => {
    const result = resolveRankingItemDisplayedContent({
      displayContent,
      translationPreview: preview,
    });
    expect(result).toBeUndefined();
    expect(getRankingItemDisplayHtml(result)).toBe("");
  });

  it("keeps an already displayed original visible while loading", () => {
    const result = resolveRankingItemDisplayedContent({
      displayContent: {
        ...displayContent,
        mode: "original",
        content: original,
      },
      translationPreview: preview,
    });
    expect(getRankingItemDisplayHtml(result)).toBe(original.content);
  });
});
