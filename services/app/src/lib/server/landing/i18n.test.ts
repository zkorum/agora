import { describe, expect, it } from "vitest";

import { baseLocale, locales } from "#lib/paraglide/runtime.js";
import { getFaqContent } from "$components/landing/faq-content";

import { ZodSupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
import { getResourcePosts } from "./resources";

type CatalogMessage = string | readonly { match: Record<string, string> }[];

function messagePatterns(message: CatalogMessage): readonly string[] {
  return typeof message === "string"
    ? [message]
    : message.flatMap((variant) => Object.values(variant.match));
}

const messages = import.meta.glob<Record<string, CatalogMessage>>(
  "/messages/*.json",
  { eager: true, import: "default" },
);
const posts = import.meta.glob<string>(
  ["/src/lib/posts/**/*.md", "!/src/lib/posts/README.md"],
  { eager: true, query: "?raw", import: "default" },
);
const englishMessages = messages["/messages/en.json"];
const englishPostPaths = Object.keys(posts).filter((path) =>
  path.startsWith("/src/lib/posts/en/"),
);
const translatedLocales = locales.filter((locale) => locale !== baseLocale);

function faqCoverage(locale: string) {
  return getFaqContent(locale).groups.map((group) =>
    group.items.map((item) => ({
      hasQuestion: Boolean(item.question.trim()),
      hasAnswer: Boolean(item.answer.trim()),
      bullets: item.bullets?.length,
      hasClosing: Boolean(item.closing?.trim()),
      comparisonRows: item.comparison?.rows.length,
      conversationGuide: item.conversationGuide,
      prioritizationGuide: item.prioritizationGuide,
      links: Array.from(
        `${item.answer} ${item.closing ?? ""}`.matchAll(/\]\(([^)]+)\)/g),
        (match) => match[1],
      ).sort(),
    })),
  );
}

describe("landing localization", () => {
  it("supports the shared display languages in order", () => {
    expect([...locales]).toEqual(
      ZodSupportedDisplayLanguageCodes.options.map((code) =>
        code.toLowerCase(),
      ),
    );
  });

  it.each(locales)("has complete messages for %s", (locale) => {
    const translatedMessages = messages[`/messages/${locale}.json`];
    expect(Object.keys(translatedMessages).sort()).toEqual(
      Object.keys(englishMessages).sort(),
    );

    for (const [key, value] of Object.entries(translatedMessages)) {
      const patterns = messagePatterns(value);
      expect(patterns.length, key).toBeGreaterThan(0);
      for (const pattern of patterns) expect(pattern.trim(), key).not.toBe("");
      const placeholders = /\{[^}]+\}/g;
      expect(new Set(patterns.join(" ").match(placeholders)), key).toEqual(
        new Set(
          messagePatterns(englishMessages[key]).join(" ").match(placeholders),
        ),
      );
    }
  });

  it.each(locales)(
    "links to the case study and live activity in the %s FAQ",
    (locale) => {
      const items = getFaqContent(locale).groups.flatMap(
        (group) => group.items,
      );
      expect(
        items.some((item) =>
          item.answer.includes("/resources/ai-charter-workshop"),
        ),
      ).toBe(true);
      expect(
        items.some((item) => item.answer.includes("](/activity/nRAynpw)")),
      ).toBe(true);
    },
  );

  it.each(translatedLocales)(
    "includes the same FAQ sections, answers, guides and links in %s",
    (locale) => {
      expect(faqCoverage(locale)).toEqual(faqCoverage(baseLocale));
    },
  );

  it.each(translatedLocales)(
    "includes both interactive guides and the skill download in the %s facilitation guide",
    (locale) => {
      const guide = posts[`/src/lib/posts/${locale}/facilitation-guide.md`];
      expect(guide).toContain("<!-- conversation-type-guide -->");
      expect(guide).toContain("<!-- prioritization-method-picker -->");
      expect(guide).toContain("/downloads/agora-facilitation.zip");
    },
  );

  it.each(translatedLocales)(
    "keeps resource categories and dates consistent in %s",
    (locale) => {
      const translatedPosts = new Map(
        getResourcePosts({ locale }).map(({ slug, type, date }) => [
          slug,
          { type, date },
        ]),
      );
      for (const { slug, type, date } of getResourcePosts({
        locale: baseLocale,
      })) {
        expect(translatedPosts.get(slug), slug).toEqual({ type, date });
      }
    },
  );

  it.each(translatedLocales)(
    "does not leave English paragraphs in %s posts",
    (locale) => {
      for (const englishPath of englishPostPaths) {
        const english = posts[englishPath];
        const translatedPath = englishPath.replace("/en/", `/${locale}/`);
        const translated = posts[translatedPath];
        expect(translated, translatedPath).toBeDefined();
        const paragraphs = english
          .split(/\n\s*\n/)
          .filter(
            (paragraph) =>
              paragraph.length > 80 &&
              !paragraph.startsWith("---") &&
              !paragraph.startsWith("<") &&
              !paragraph.startsWith("!["),
          );
        const untranslated = paragraphs.filter((paragraph) =>
          translated.includes(paragraph),
        );
        expect(untranslated, translatedPath).toEqual([]);
      }
    },
  );
});
