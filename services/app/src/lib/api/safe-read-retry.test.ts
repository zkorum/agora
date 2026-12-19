import { expect, it, vi } from "vitest";

import { ApiRequestError } from "./api-request-error.js";
import { readUncachedOutcome } from "./safe-read-retry.js";

it("cancels an outcome check during Retry-After without waiting or retrying", async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    const read = vi
      .fn()
      .mockRejectedValue(
        new ApiRequestError({ kind: "http", status: 429, retryAfter: "2" }),
      );
    const pending = readUncachedOutcome({ read, signal: controller.signal });
    await vi.advanceTimersByTimeAsync(25);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(vi.getTimerCount()).toBe(0);
    expect(read).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
