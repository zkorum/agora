import {
  AxiosError,
  AxiosHeaders,
  type InternalAxiosRequestConfig,
} from "axios";
import type { AnalysisData } from "src/utils/api/comment/comment";
import { afterEach, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, shallowRef } from "vue";

import { useMappingDescriptions } from "./useMappingDescriptions";

const { send, challenge } = vi.hoisted(() => ({
  send: vi.fn<(config: InternalAxiosRequestConfig) => Promise<unknown>>(),
  challenge: vi.fn<() => Promise<string>>(),
}));
vi.mock("src/utils/api/client", async () => {
  const { default: axios } = await import("axios");
  return {
    api: axios.create({
      adapter: async (config) => ({
        config,
        status: 200,
        statusText: "OK",
        headers: {},
        data: await send(config),
      }),
    }),
  };
});
vi.mock("src/utils/api/common", () => ({
  useCommonApi: () => ({
    buildEncodedUcan: () => Promise.resolve("synthetic"),
    createRawAxiosRequestConfig: ({ signal }: { signal: AbortSignal }) => ({
      signal,
    }),
  }),
}));
vi.mock("src/utils/api/contentTranslation/translationChallenge", () => ({
  translationChallenge: challenge,
}));
vi.mock("src/utils/auth/waitForAuthInitialization", () => ({
  waitForAuthInitialization: () => Promise.resolve(),
}));
vi.mock("src/stores/authentication", () => ({
  useAuthenticationStore: () => ({}),
}));
vi.mock("src/stores/language", () => ({
  useLanguageStore: () => ({ displayLanguage: "fr" }),
}));

function setup(action: "automatic" | "generate") {
  const scope = effectScope();
  const enabled = ref(true);
  const refresh = vi.fn(() => Promise.resolve(true));
  const data: AnalysisData = {
    consensusAgree: [],
    consensusDisagree: [],
    controversial: [],
    polisClusters: {},
    groupDescriptionDisplay: {
      displayedLocale: action === "generate" ? null : "en",
    },
    manifest: {
      aiLabelsExpected: true,
      descriptions: {
        action,
        descriptionCursor: "variant",
        checkpointSlugId: "checkpt1",
      },
      analysisViewResolution: {
        requestedView: "3",
        canonicalView: "3",
        resolvedGroupCount: 3,
        resolvedCandidateId: 5,
        resolvedBy: "fixed_count",
        variantsEnabled: true,
        options: [],
      },
    },
  };
  const frame = shallowRef(data);
  const descriptions = scope.run(() =>
    useMappingDescriptions({
      conversationSlugId: () => "activity",
      enabled: () => enabled.value,
      analysis: () => frame.value,
      refresh,
    })
  );
  return { ...descriptions, frame, enabled, refresh, scope };
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

function liveFrame(data: AnalysisData, cursor: string): AnalysisData {
  const { manifest } = data;
  if (!manifest?.descriptions) throw new Error("Missing description action");
  return {
    ...data,
    frameKey: {
      mode: "live",
      conversationViewSnapshotId: 1,
      analysisSnapshotId: 1,
      candidateId: 5,
    },
    manifest: {
      ...manifest,
      descriptions: {
        action: manifest.descriptions.action,
        descriptionCursor: cursor,
      },
    },
  };
}

it("continues only the activated live variant across revisions and pauses when inactive", async () => {
  const { control, frame, scope, enabled } = setup("generate");
  try {
    send.mockResolvedValue({ status: "requested" });
    const checkpoint = frame.value;
    frame.value = liveFrame(checkpoint, "first");
    await nextTick();
    const action = control?.value;
    if (action?.kind !== "generate") throw new Error("Missing action");
    await action.submit();
    frame.value = liveFrame(checkpoint, "next");
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    enabled.value = false;
    frame.value = liveFrame(checkpoint, "second");
    await nextTick();
    expect(send).toHaveBeenCalledTimes(2);
    enabled.value = true;
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(send.mock.calls[2][0].data))).toMatchObject({
      analysisView: "3",
      descriptionCursor: "second",
    });
    frame.value = checkpoint;
    await nextTick();
    expect(control?.value).toMatchObject({ kind: "generate", failed: false });
    expect(send).toHaveBeenCalledTimes(3);
  } finally {
    scope.stop();
  }
});

it("does not restart the English grace period on each live update", async () => {
  vi.useFakeTimers();
  const { scope, frame, hiddenFallbackLabels } = setup("automatic");
  try {
    send.mockResolvedValue({ status: "requested" });
    const live = liveFrame(frame.value, "first");
    if (!live.frameKey) throw new Error("Missing frame");
    frame.value = {
      ...live,
      groupLabels: {
        frameKey: live.frameKey,
        groupDescriptionDisplay: { displayedLocale: "en" },
        labels: {
          "0": {
            key: "0",
            aiLabel: "Group A",
            aiSummary: "Summary",
            isEnglishFallback: true,
          },
        },
      },
    };
    await nextTick();
    expect(hiddenFallbackLabels?.value?.["0"]).toBeDefined();
    await vi.advanceTimersByTimeAsync(500);
    frame.value = liveFrame(frame.value, "second");
    await nextTick();
    await vi.advanceTimersByTimeAsync(250);
    expect(hiddenFallbackLabels?.value).toBeUndefined();
  } finally {
    scope.stop();
  }
});

it("extends only active translations, keeps revealed English and caps rapid replacements", async () => {
  vi.useFakeTimers();
  send.mockResolvedValue({ status: "requested" });
  const { scope, frame, hiddenFallbackLabels } = setup("automatic");
  try {
    const live = liveFrame(frame.value, "first");
    function update(
      aiLabel: string,
      translationState: "queued" | "processing"
    ) {
      if (!live.frameKey) throw new Error("Missing frame");
      frame.value = {
        ...liveFrame(live, aiLabel),
        groupLabels: {
          frameKey: live.frameKey,
          groupDescriptionDisplay: { displayedLocale: "en" },
          labels: {
            "0": {
              key: "0",
              aiLabel,
              aiSummary: "New",
              isEnglishFallback: true,
              translationState,
            },
            "1": {
              key: "1",
              aiLabel: "Waiting",
              aiSummary: "Old",
              isEnglishFallback: true,
              translationState: "queued",
            },
            "2": {
              key: "2",
              aiLabel: "Failed",
              aiSummary: "Old",
              isEnglishFallback: true,
              translationState: "failed",
            },
          },
        },
      };
    }
    update("First", "queued");
    await vi.advanceTimersByTimeAsync(450);
    expect(Object.keys(hiddenFallbackLabels?.value ?? {})).toEqual(["0", "1"]);
    update("First", "processing");
    await vi.advanceTimersByTimeAsync(550);
    expect(Object.keys(hiddenFallbackLabels?.value ?? {})).toEqual(["0"]);
    update("Second", "processing");
    await vi.advanceTimersByTimeAsync(2999);
    expect(hiddenFallbackLabels?.value?.["0"]).toBeDefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(hiddenFallbackLabels?.value).toBeUndefined();
    update("Third", "queued");
    await nextTick();
    expect(Object.keys(hiddenFallbackLabels?.value ?? {})).toEqual(["0"]);
  } finally {
    scope.stop();
  }
});

it("waits for a click, verifies once and keeps the selected variant through the challenge", async () => {
  const { control, scope } = setup("generate");
  try {
    await nextTick();
    expect(send).not.toHaveBeenCalled();
    const button = control?.value;
    if (button?.kind !== "generate") throw new Error("Missing action");
    send
      .mockImplementationOnce((config) => {
        throw new AxiosError("Challenge", undefined, config, undefined, {
          config,
          data: {},
          headers: new AxiosHeaders(),
          status: 428,
          statusText: "Verification required",
        });
      })
      .mockResolvedValueOnce({ status: "requested" });
    challenge.mockResolvedValueOnce("fresh");
    await Promise.all([button.submit(), button.submit()]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(challenge).toHaveBeenCalledTimes(1);
    const [[initial], [verified]] = send.mock.calls;
    expect(initial.headers.has("x-turnstile-token")).toBe(false);
    expect(verified.headers.get("x-turnstile-token")).toBe("fresh");
    expect(verified.data).toBe(initial.data);
    expect(JSON.parse(String(verified.data))).toMatchObject({
      analysisView: "3",
      descriptionCursor: "variant",
      checkpointSlugId: "checkpt1",
    });
    expect(control?.value?.kind).toBe("preparing");
  } finally {
    scope.stop();
  }
});

it("honors Retry-After and waits for a deliberate retry after rejection", async () => {
  vi.useFakeTimers();
  send.mockImplementationOnce((config) => {
    throw new AxiosError("Limited", undefined, config, undefined, {
      config,
      data: {},
      headers: new AxiosHeaders({ "retry-after": "2" }),
      status: 429,
      statusText: "Too Many Requests",
    });
  });
  const { control, scope, frame, hiddenFallbackLabels } = setup("automatic");
  try {
    const live = liveFrame(frame.value, "limited");
    if (!live.frameKey) throw new Error("Missing frame");
    frame.value = {
      ...live,
      groupLabels: {
        frameKey: live.frameKey,
        groupDescriptionDisplay: { displayedLocale: "en" },
        labels: {
          "0": {
            key: "0",
            aiLabel: "Walkers",
            aiSummary: "Summary",
            isEnglishFallback: true,
          },
        },
      },
    };
    await nextTick();
    expect(hiddenFallbackLabels?.value?.["0"]).toBeDefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(hiddenFallbackLabels?.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1998);
    expect(control?.value).toMatchObject({ limited: true });
    await vi.advanceTimersByTimeAsync(1);
    const retry = control?.value;
    expect(retry).toMatchObject({ limited: false, failed: true });
    expect(send).toHaveBeenCalledOnce();
    if (retry?.kind !== "generate") throw new Error("Missing retry");
    send.mockResolvedValueOnce({ status: "requested" });
    await retry.submit();
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    scope.stop();
  }
});

it("keeps the English fallback and checks a lost translation reply without replaying", async () => {
  send.mockRejectedValueOnce(new AxiosError("Disconnected"));
  const { control, scope, enabled, refresh } = setup("automatic");
  try {
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(control?.value).toMatchObject({ kind: "generate", failed: true });
    enabled.value = false;
    await nextTick();
    enabled.value = true;
    await nextTick();
    expect(send).toHaveBeenCalledOnce();
  } finally {
    scope.stop();
  }
});
