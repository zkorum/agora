import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { getSeedOpinionComparisonKey } from "../../../../../shared/src/seedOpinions.js";

/** Rank local Mapping examples for the mock workspace; no draft text leaves the tab. */
export function sampleSeedSuggestions({
  title,
  body,
  existingStatements,
  history,
}: {
  title: string;
  body: string;
  existingStatements: readonly string[];
  history: readonly string[];
}): string[] {
  const samples = [
    m.authoring_sample_trial(),
    m.authoring_sample_cost(),
    m.authoring_sample_access(),
    m.demo_trees(),
    m.demo_buses(),
    m.demo_crossings(),
    m.demo_benches(),
  ];
  const seen = new Set(
    [...existingStatements, ...history].map(getSeedOpinionComparisonKey),
  );
  const locale = getLocale();
  const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
  function words(text: string) {
    const result = new Set<string>();
    for (const part of segmenter.segment(text.toLocaleLowerCase(locale))) {
      if (part.isWordLike) result.add(part.segment);
    }
    return result;
  }
  const context = words(
    [title, htmlToCountedText(body), ...existingStatements].join(" "),
  );
  return samples
    .filter((sample) => !seen.has(getSeedOpinionComparisonKey(sample)))
    .map((text) => ({
      text,
      matches: [...words(text)].filter((word) => context.has(word)).length,
    }))
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 3)
    .map(({ text }) => text);
}
