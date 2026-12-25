import {
  AxiosError,
  AxiosHeaders,
  type InternalAxiosRequestConfig,
} from "axios";
import type { AnalysisData } from "src/utils/api/comment/comment";
import { afterEach, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";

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
  const control = scope.run(() =>
    useMappingDescriptions({
      conversationSlugId: () => "activity",
      enabled: () => enabled.value,
      analysis: () => data,
      refresh,
    })
  );
  return { control, enabled, refresh, scope };
}

afterEach(() => vi.resetAllMocks());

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

it("keeps the English fallback and checks a lost translation reply without replaying", async () => {
  send.mockRejectedValueOnce(new AxiosError("Disconnected"));
  const { control, scope, enabled, refresh } = setup("automatic");
  try {
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(control?.value).toBeUndefined();
    enabled.value = false;
    await nextTick();
    enabled.value = true;
    await nextTick();
    expect(send).toHaveBeenCalledOnce();
  } finally {
    scope.stop();
  }
});
