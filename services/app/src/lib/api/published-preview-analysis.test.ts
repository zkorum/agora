import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { createPublishedPreviewAnalysis } from "./published-preview-analysis.js";

const timeline = {
  kind: "report",
  method: "pairwise",
  isClosed: false,
  checkpoints: ["abcdefgh", "ijklmnop"].map((checkpointSlugId) => ({
    checkpointSlugId,
    createdAt: "2026-12-11T00:00:00Z",
    reasons: [],
  })),
};

function comparisonPreview(fetch: typeof globalThis.fetch) {
  const controller = new AbortController();
  const read = createPublishedPreviewAnalysis({
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch,
    }),
    signal: controller.signal,
    method: "comparisons",
    locale: "en",
    conversationSlugId: "garden",
    closed: false,
    visibility: "everyone",
  });
  return {
    read,
    close: () => {
      controller.abort();
    },
  };
}

it("does not copy public reports after visibility is narrowed in Setup", async () => {
  const controller = new AbortController();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch,
  });
  try {
    const read = createPublishedPreviewAnalysis({
      client,
      signal: controller.signal,
      method: "mapping",
      locale: "en",
      conversationSlugId: "garden",
      closed: false,
      visibility: "while_closed",
    });
    const snapshot = await read();
    expect(snapshot).toEqual({ kind: "restricted", reason: "while_closed" });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    controller.abort();
  }
});

it("discards an admitted timeline if a later participant read reports a restriction", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(timeline))
    .mockResolvedValueOnce(
      Response.json({ kind: "restricted", reason: "facilitators_only" }),
    );
  const { read, close } = comparisonPreview(fetch);
  try {
    const result = await read();
    expect(result).toEqual({ kind: "restricted", reason: "facilitators_only" });
    await read("0");
    expect(
      fetch.mock.calls.map(
        ([request]) =>
          new URL(request instanceof Request ? request.url : request).pathname,
      ),
    ).toEqual([
      "/api/v1/conversation/participant/comparisons/report",
      "/api/v1/conversation/participant/survey/report",
    ]);
  } finally {
    close();
  }
});

it("reads only the selected checkpoint from an admitted timeline and retires it on denial", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(timeline))
    .mockResolvedValueOnce(
      Response.json({ kind: "unavailable", reason: "no_capture" }),
    )
    .mockResolvedValueOnce(Response.json(timeline))
    .mockResolvedValueOnce(
      Response.json({ kind: "unavailable", reason: "no_capture" }),
    )
    .mockResolvedValueOnce(
      Response.json({ kind: "restricted", reason: "while_closed" }),
    );
  const { read, close } = comparisonPreview(fetch);
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ kind: "comparisons" });
    expect(fetch).toHaveBeenCalledTimes(2);
    await read("abcdefgh");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await read("1")).toMatchObject({
      kind: "checkpoint",
      comparison: timeline,
      survey: { kind: "unavailable", reason: "no_capture" },
    });
    expect(fetch).toHaveBeenCalledTimes(4);
    const request = fetch.mock.calls[2]?.[0];
    if (!(request instanceof Request))
      throw new Error("Missing historical request");
    expect(request.headers.has("Authorization")).toBe(false);
    expect(await request.json()).toEqual({
      conversationSlugId: "garden",
      checkpointSlugId: "ijklmnop",
    });
    const survey = fetch.mock.calls[3]?.[0];
    if (!(survey instanceof Request)) throw new Error("Missing survey request");
    expect(survey.headers.has("Authorization")).toBe(false);
    expect(await survey.json()).toEqual({
      conversationSlugId: "garden",
      comparison: { checkpointSlugId: "ijklmnop" },
    });
    expect(await read("0")).toEqual({
      kind: "restricted",
      reason: "while_closed",
    });
    await read("1");
    expect(fetch).toHaveBeenCalledTimes(5);
  } finally {
    close();
  }
});

it("re-reads a split publication before copying a comparison survey into Preview", async () => {
  const ranking = (surveyFrame: string) =>
    Response.json({
      ...timeline,
      frame: {
        surveyFrame,
        ranking: [],
        counts: {
          itemCount: 0,
          comparisonCount: 0,
          participantCount: 0,
          totalComparisonCount: 0,
          totalParticipantCount: 0,
        },
      },
    });
  const survey = () =>
    Response.json({
      kind: "report",
      basis: "captured",
      hasSurvey: true,
      surveyFrame: "ijklmnop",
      rows: [],
      suppressionThreshold: 5,
    });
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(ranking("abcdefgh"))
    .mockResolvedValueOnce(survey())
    .mockResolvedValueOnce(ranking("ijklmnop"))
    .mockResolvedValueOnce(survey());
  const { read, close } = comparisonPreview(fetch);
  try {
    expect(await read()).toMatchObject({
      kind: "comparisons",
      current: { frame: { surveyFrame: "ijklmnop" } },
      survey: { surveyFrame: "ijklmnop" },
    });
  } finally {
    close();
  }
});

it("aborts a pending report on exit without following a late reply with a survey request", async () => {
  const started = Promise.withResolvers<AbortSignal>();
  const reply = Promise.withResolvers<Response>();
  const fetch = vi.fn<typeof globalThis.fetch>((request) => {
    if (request instanceof Request) started.resolve(request.signal);
    return reply.promise;
  });
  const { read, close } = comparisonPreview(fetch);
  const report = read();
  const signal = await started.promise;
  close();
  reply.resolve(Response.json(timeline));
  await expect(report).rejects.toThrow();
  expect(signal.aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});
