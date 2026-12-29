import { infiniteQueryOptions, queryOptions } from "@tanstack/svelte-query";

import { getLocale, type Locale } from "#lib/paraglide/runtime.js";

import type {
  GeographyRequest,
  GeographyResponse,
  SurveyGeography,
} from "../../../../shared/src/surveyGeography.js";
import { createPublicConversationPageClient } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import { postApiV1SurveyGeographySearch } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

async function readGeography({
  body,
  signal,
  locale,
}: {
  body: GeographyRequest;
  signal: AbortSignal;
  locale: Locale;
}) {
  const client = createPublicConversationPageClient(globalThis.fetch);
  if (!client) throw new Error("Missing API origin");
  const { data } = await postApiV1SurveyGeographySearch({
    client,
    headers: apiLanguageHeaders(locale),
    body,
    signal,
    throwOnError: true,
  });
  return data;
}

export function surveyGeographyOptions(body: GeographyRequest) {
  const locale = getLocale();
  return queryOptions({
    queryKey: ["survey-geography", locale, body],
    queryFn: ({ signal }) => readGeography({ body, signal, locale }),
    staleTime: body.edition ? Infinity : 60_000,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}

export function surveyGeographyAnswerOptions(body: {
  answers: SurveyGeography;
  search: string;
  selected: string | undefined;
}) {
  const locale = getLocale();
  return infiniteQueryOptions({
    queryKey: ["survey-geography", "answers", locale, body],
    initialPageParam: 0,
    getNextPageParam: (page: GeographyResponse) => page.nextOffset,
    queryFn: ({ signal, pageParam }) =>
      readGeography({
        body: { ...body, coverage: [], offset: pageParam },
        locale,
        signal,
      }),
    gcTime: 0,
    staleTime: Infinity,
    ...safeReadRetry,
  });
}
