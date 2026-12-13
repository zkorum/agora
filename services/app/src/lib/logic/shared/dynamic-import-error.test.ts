import { describe, expect, it, vi } from "vitest";

import {
  createDynamicImportRecovery,
  isDynamicImportError,
} from "./dynamic-import-error";

describe("dynamic import error detection", () => {
  it.each([
    "Failed to fetch dynamically imported module: /_app/immutable/nodes/2.js",
    "error loading dynamically imported module: /_app/immutable/nodes/2.js",
    "Importing a module script failed.",
  ])("recognizes %s", (message) => {
    expect(isDynamicImportError(new TypeError(message))).toBe(true);
  });

  it.each([
    new TypeError("Request failed"),
    new TypeError("Application failed while Loading chunk metadata"),
    new Error("Failed to fetch dynamically imported module: /page.js"),
    "Failed to fetch dynamically imported module: /page.js",
  ])("rejects unrelated or non-native errors", (error) => {
    expect(isDynamicImportError(error)).toBe(false);
  });
});

function createEnvironment() {
  return {
    isDevelopment: false,
    isOnline: vi.fn(() => true),
    now: () => 20_000,
    readLastReload: vi.fn<() => string | null>(() => null),
    writeLastReload: vi.fn<(timestamp: string) => void>(),
    reload: vi.fn<() => void>(),
    warn: vi.fn<(message: string) => void>(),
  };
}

const dynamicImportError = new TypeError(
  "Failed to fetch dynamically imported module: /_app/immutable/nodes/2.js",
);

describe("dynamic import error recovery", () => {
  it("records the cooldown and reloads only once for duplicate errors", () => {
    const environment = createEnvironment();
    const recover = createDynamicImportRecovery(environment);

    expect(recover(dynamicImportError)).toBe(true);
    expect(environment.writeLastReload).toHaveBeenCalledWith("20000");
    environment.isOnline.mockReturnValue(false);
    expect(recover(dynamicImportError)).toBe(true);
    expect(environment.reload).toHaveBeenCalledOnce();
  });

  it.each([
    { reason: "offline", online: false },
    { reason: "in development", isDevelopment: true },
    { reason: "in cooldown", lastReload: "15000" },
  ])(
    "does not reload or extend the cooldown while $reason",
    ({ online = true, isDevelopment = false, lastReload = null }) => {
      const environment = createEnvironment();
      const recover = createDynamicImportRecovery({
        ...environment,
        isDevelopment,
        isOnline: () => online,
        readLastReload: () => lastReload,
      });
      expect(recover(dynamicImportError)).toBe(false);
      expect(environment.writeLastReload).not.toHaveBeenCalled();
      expect(environment.reload).not.toHaveBeenCalled();
    },
  );

  it.each(["readLastReload", "writeLastReload"] as const)(
    "does not reload when session storage fails at %s",
    (operation) => {
      const environment = createEnvironment();
      environment[operation].mockImplementation(() => {
        throw new DOMException("Storage disabled", "SecurityError");
      });
      const recover = createDynamicImportRecovery(environment);

      expect(recover(dynamicImportError)).toBe(false);
      expect(environment.reload).not.toHaveBeenCalled();
    },
  );

  it("does not throw or consume the error when reload fails", () => {
    const environment = createEnvironment();
    environment.reload.mockImplementation(() => {
      throw new DOMException("Reload blocked", "SecurityError");
    });
    const recover = createDynamicImportRecovery(environment);

    expect(recover(dynamicImportError)).toBe(false);
  });

  it("does not intercept unrelated errors", () => {
    const environment = createEnvironment();
    const recover = createDynamicImportRecovery(environment);

    expect(recover(new Error("Request failed"))).toBe(false);
    expect(environment.reload).not.toHaveBeenCalled();
  });
});
