import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
import * as m from "#lib/paraglide/messages.js";
import type { Locale } from "#lib/paraglide/runtime.js";
import {
  type ContentAuthor,
  contentAuthorName,
} from "$logic/agora/content-author.js";
import {
  type GatheringResponseFormat,
  getGatheringResponseFields,
  normalizeGatheringSearch,
} from "$logic/agora/gathering-format.js";
import { parseAuthorTimestamp } from "$logic/shared/relative-time.js";

export type GatheringResponseSort = "newest" | "oldest";

export function prepareGatheringRows({
  responses,
  responseFormat,
  locale,
}: {
  responses: readonly GatheringAnalysisResponse[];
  responseFormat: Readonly<GatheringResponseFormat>;
  locale: Locale;
}) {
  const seedLabel = m.gathering_analysis_seed({}, { locale });
  const anonymous = m.gathering_analysis_anonymous({}, { locale });
  return responses.map((response) => {
    const fields = getGatheringResponseFields({
      responseFormat,
      answers: response.answers,
    });
    const username = response.authorUsername?.trim()
      ? response.authorUsername
      : undefined;
    const author = {
      ...(username
        ? { username }
        : { name: response.isSeed ? seedLabel : anonymous }),
      timestamp: parseAuthorTimestamp(response.savedAt),
      detail: response.isSeed && username ? seedLabel : undefined,
    } satisfies ContentAuthor;
    // Most visits only browse. Normalize full answers once, on the first search.
    let searchTerms: string[] | undefined;
    return {
      id: response.responseSlugId,
      source: response,
      get searchTerms(): readonly string[] {
        return (searchTerms ??= [
          contentAuthorName(author),
          ...fields.map(({ value }) => value),
        ].map((text) => normalizeGatheringSearch({ text, locale })));
      },
      author,
      fields,
    };
  });
}

export type GatheringRow = ReturnType<typeof prepareGatheringRows>[number];

export function sortGatheringRows({
  rows,
  sort,
}: {
  rows: readonly GatheringRow[];
  sort: GatheringResponseSort;
}) {
  return [...rows].sort(({ author: a }, { author: b }) => {
    // Seeds without a date follow dated submissions in either direction.
    if (a.timestamp === undefined) return b.timestamp === undefined ? 0 : 1;
    if (b.timestamp === undefined) return -1;
    return sort === "newest"
      ? b.timestamp - a.timestamp
      : a.timestamp - b.timestamp;
  });
}
