import { logBrowserEvent } from "src/utils/devLogger";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  window.history.replaceState({}, "", "/");
  Reflect.deleteProperty(navigator, "sendBeacon");
  vi.restoreAllMocks();
});

describe("development browser logging privacy", () => {
  it("omits search terms and fragments from the logged location", () => {
    const fetch = vi.spyOn(window, "fetch").mockResolvedValue(new Response());
    window.history.replaceState(
      {},
      "",
      "/settings/account/email-updates?search=private-query#private-fragment"
    );
    logBrowserEvent({
      level: "info",
      category: "navigation",
      message: "route_change",
    });
    const body = fetch.mock.calls[0]?.[1]?.body;
    expect(body).toContain("/settings/account/email-updates");
    expect(body).not.toContain("private-");
  });

  it("does not persist runtime logs from recipient action routes", () => {
    const sendBeacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: sendBeacon,
    });
    window.history.replaceState(
      {},
      "",
      "/email-updates/preferences/secret-token"
    );

    logBrowserEvent({
      level: "error",
      category: "runtime_error",
      message: "Failed on /email-updates/preferences/secret-token",
    });

    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
