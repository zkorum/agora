import type { Locale } from "#lib/paraglide/runtime.js";

import type {
  gatheringAnswers,
  gatheringResponseFormat,
} from "../../../../../shared/src/gathering.js";

type GatheringAnswers = ReturnType<typeof gatheringAnswers.parse>;
export type GatheringResponseFormat = ReturnType<
  typeof gatheringResponseFormat.parse
>;

export interface AnsweredGatheringField {
  readonly fieldId: string;
  readonly label: string;
  readonly value: string;
}

const segmenters = new Map<Locale, Intl.Segmenter>();
const lineBreak = /[\r\n\u2028\u2029]/u;

/** Excerpts are display-only; the reader always gets the original field values. */
export function getGatheringExcerpt({
  text,
  limit,
  locale,
  singleLine = true,
}: {
  text: string;
  limit: number;
  locale: Locale;
  singleLine?: boolean;
}): string {
  const trimmed = text.trim();
  // UTF-16 length is an upper bound on the number of graphemes.
  if (trimmed.length <= limit && (!singleLine || !lineBreak.test(trimmed)))
    return trimmed;

  let segmenter = segmenters.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
    segmenters.set(locale, segmenter);
  }
  let length = 0;
  for (const { index, segment } of segmenter.segment(trimmed)) {
    if (length === limit || (singleLine && lineBreak.test(segment))) {
      return `${trimmed.slice(0, index).trimEnd()}…`;
    }
    length++;
  }
  return trimmed;
}

export function getGatheringCardFields({
  fields,
  locale,
}: {
  fields: readonly AnsweredGatheringField[];
  locale: Locale;
}): readonly AnsweredGatheringField[] {
  return fields.slice(0, 3).map((field) => ({
    ...field,
    value: getGatheringExcerpt({
      text: field.value,
      limit: 120,
      locale,
      singleLine: false,
    }),
  }));
}

export function normalizeGatheringSearch({
  text,
  locale,
}: {
  text: string;
  locale: string;
}) {
  return text.normalize().toLocaleLowerCase(locale);
}

export function getGatheringResponseFields({
  responseFormat,
  answers,
}: {
  responseFormat: Readonly<GatheringResponseFormat>;
  answers: Readonly<GatheringAnswers>;
}): readonly AnsweredGatheringField[] {
  const values = new Map(answers.map(({ fieldId, value }) => [fieldId, value]));
  return responseFormat.flatMap(({ fieldId, label }) => {
    const value = values.get(fieldId);
    return value?.trim() ? [{ fieldId, label, value }] : [];
  });
}

/** Editable UI presets; the saved format contains only a character limit. */
export const gatheringAnswerLimits = { short: 240, long: 2_000 } as const;

export function getGatheringAnswerPreset(
  limit: number | undefined,
): keyof typeof gatheringAnswerLimits | undefined {
  if (limit === gatheringAnswerLimits.short) return "short";
  if (limit === gatheringAnswerLimits.long) return "long";
  return undefined;
}
