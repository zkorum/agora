import type { init as initializeSentry } from "@sentry/sveltekit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ErrorRoute } from "#lib/sentry-options.js";

const { captureException, init, recover, page } = vi.hoisted(() => ({
  captureException: vi.fn(),
  init: vi.fn<typeof initializeSentry>(),
  recover: vi.fn(() => false),
  page: { route: { id: "/" } },
}));

vi.mock("$app/state", () => ({ page }));
vi.mock("@sentry/sveltekit", () => ({ captureException, init }));
vi.mock("$logic/shared/dynamic-import-error", () => ({
  recoverFromDynamicImportError: recover,
}));

const event: ErrorRoute = { route: { id: "/email-updates/[action]/[token]" } };

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_SENTRY_ENABLED", "true");
  vi.stubEnv("VITE_STAGING", "false");
  recover.mockReturnValue(false);
  page.route.id = "/";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("client error hook", () => {
  it("returns synchronously and reports consecutive errors with one SDK initialization", async () => {
    const { handleError } = await import("./hooks.client.js");
    const hook = vi.fn(handleError);
    const errors = [new Error("first"), new Error("second")];

    for (const error of errors) {
      hook({ kind: "unknown", error, event });
    }

    expect(hook.mock.results).toEqual(
      errors.map(() => ({ type: "return", value: undefined })),
    );
    await vi.waitFor(() => {
      expect(captureException).toHaveBeenCalledTimes(2);
    });
    expect(init).toHaveBeenCalledOnce();
    const options = init.mock.calls.at(0)?.at(0);
    expect(options?.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      databaseQueryData: false,
      genAI: { inputs: false, outputs: false },
    });
    expect(options?.tracesSampleRate).toBeUndefined();
    expect(options?.tracesSampler).toBeUndefined();
    for (const error of errors)
      expect(captureException).toHaveBeenCalledWith(error, {
        tags: { kitRoute: event.route.id },
      });
  });

  it("preserves expected errors without initializing telemetry", async () => {
    const { handleError } = await import("./hooks.client.js");
    const hook = vi.fn(handleError);

    hook({
      event,
      kind: "app",
      error: { status: 403, message: "Forbidden" },
    });
    hook({
      event,
      kind: "framework",
      error: { status: 404, message: "Not found" },
    });
    expect(hook).toHaveReturnedWith(undefined);
    expect(recover).not.toHaveBeenCalled();
    expect(init).not.toHaveBeenCalled();
  });

  it("does not report an error already handled by import recovery", async () => {
    recover.mockReturnValue(true);
    const { handleError } = await import("./hooks.client.js");

    handleError({
      event,
      kind: "unknown",
      error: new TypeError("chunk unavailable"),
    });
    expect(init).not.toHaveBeenCalled();
  });

  it("does not reload an active ballot when a different route fails to preload", async () => {
    page.route.id = "/(agora)/conversation/[conversationSlugId]";
    const { handleError } = await import("./hooks.client.js");
    handleError({
      event,
      kind: "unknown",
      error: new TypeError(
        "Failed to fetch dynamically imported module: /chunk.js",
      ),
    });
    expect(recover).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(captureException).toHaveBeenCalledOnce();
    });
  });

  it.each(["development", "staging", "opted-out production"])(
    "does not initialize telemetry in %s",
    async (environment) => {
      vi.stubEnv("PROD", environment !== "development");
      vi.stubEnv("VITE_STAGING", environment === "staging" ? "true" : "false");
      vi.stubEnv(
        "VITE_SENTRY_ENABLED",
        environment === "opted-out production" ? "false" : "true",
      );
      const diagnostic = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const { handleError } = await import("./hooks.client.js");

      handleError({
        kind: "unknown",
        error: new Error("preview error"),
        event,
      });
      expect(init).not.toHaveBeenCalled();
      expect(captureException).not.toHaveBeenCalled();
      if (environment !== "development")
        expect(diagnostic.mock.calls).toEqual([
          ["[Client Error]", event.route.id],
        ]);
    },
  );

  it("contains asynchronous reporting failures", async () => {
    init.mockImplementationOnce(() => {
      throw new Error("SDK unavailable");
    });
    const diagnostic = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { handleError } = await import("./hooks.client.js");

    handleError({ kind: "unknown", error: new Error("original"), event });
    await vi.waitFor(() => {
      expect(diagnostic.mock.calls).toEqual([
        ["[Sentry] Failed to report client error", event.route.id],
      ]);
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("retries initialization after a failed attempt", async () => {
    init.mockImplementationOnce(() => {
      throw new Error("SDK unavailable");
    });
    const diagnostic = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { handleError } = await import("./hooks.client.js");

    handleError({ kind: "unknown", error: new Error("first"), event });
    await vi.waitFor(() => {
      expect(diagnostic).toHaveBeenCalledOnce();
    });

    const error = new Error("after recovery");
    handleError({ kind: "unknown", error, event });
    await vi.waitFor(() => {
      expect(captureException).toHaveBeenCalledWith(error, {
        tags: { kitRoute: event.route.id },
      });
    });
    expect(init).toHaveBeenCalledTimes(2);
  });

  it("contains capture failures without reinitializing a working SDK", async () => {
    captureException.mockImplementationOnce(() => {
      throw new Error("capture unavailable");
    });
    const diagnostic = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { handleError } = await import("./hooks.client.js");

    handleError({ kind: "unknown", error: new Error("first"), event });
    await vi.waitFor(() => {
      expect(diagnostic).toHaveBeenCalledOnce();
    });

    const error = new Error("second");
    handleError({ kind: "unknown", error, event });
    await vi.waitFor(() => {
      expect(captureException).toHaveBeenCalledWith(error, {
        tags: { kitRoute: event.route.id },
      });
    });
    expect(init).toHaveBeenCalledOnce();
  });
});
