import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { activitySurveyReportOptions } from "./activity-survey-report.js";
import { createApiClient } from "./create-api-client.js";
import { publicGatheringResponsesOptions } from "./gathering-participant-read.js";

it("a restricted Gathering window retires the paused participant Survey", async () => {
  const cache = new QueryClient();
  const fieldId = crypto.randomUUID();
  const responses = Array.from({ length: 101 }, (_, i) => {
    const sourceVersion = crypto.randomUUID();
    const answers = [{ fieldId, value: `Answer ${String(i)}` }];
    return {
      responseSlugId: `r${String(101 - i)}`,
      sourceVersion,
      answers,
      isSeed: false,
      isOwn: false,
      savedAt: "2026-01-01T00:00:00Z",
      displayContent: {
        sourceVersion,
        status: "available",
        mode: "original",
        content: { answers },
        translationControl: null,
      },
    };
  });
  const totals = {
    accessibleCount: responses.length,
    participantResponseCount: responses.length,
  };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({
        ...totals,
        responses: responses.slice(0, 100),
        nextCursor: 2,
        pageVersion: "a".repeat(43),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...totals,
        responses: responses.slice(100),
        pageVersion: "b".repeat(43),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        kind: "report",
        basis: "current",
        hasSurvey: true,
        rows: [],
        suppressionThreshold: 5,
      }),
    )
    .mockResolvedValueOnce(Response.json({ status: "restricted" }));
  const scope = {
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch,
    }),
    conversationSlugId: "garden",
    locale: "en" as const,
  };
  const survey = activitySurveyReportOptions({
    ...scope,
    audience: "participant",
  });
  const collection = publicGatheringResponsesOptions({
    ...scope,
    getRequiredCount: () => Infinity,
  });
  try {
    await cache.infiniteQuery(collection);
    await cache.query(survey);
    await cache.infiniteQuery(collection);
    expect(cache.getQueryData(survey.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});
