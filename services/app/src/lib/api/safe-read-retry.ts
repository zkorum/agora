import type { CreateQueryOptions } from "@tanstack/svelte-query";

import { ApiRequestError } from "./api-request-error.js";

const transientStatuses = new Set([408, 429, 500, 502, 503, 504]);

function retryDelayMs(error: Error): number {
  if (error instanceof ApiRequestError && error.failure.kind === "http") {
    const value = error.failure.retryAfter;
    if (value !== null) {
      if (/^\d+$/.test(value)) return Number(value) * 1000;
      const time = Date.parse(value);
      if (Number.isFinite(time)) return Math.max(0, time - Date.now());
    }
  }
  return 500;
}

export const safeReadRetry = {
  // Make manual Retry a real attempt even when the browser's online hint is stale.
  networkMode: "always",
  retry: (failureCount: number, error: Error) =>
    failureCount === 0 &&
    error instanceof ApiRequestError &&
    (error.failure.kind === "network" ||
      (error.failure.kind === "http" &&
        transientStatuses.has(error.failure.status))) &&
    // If the server asks for a longer wait, give control back to the section.
    retryDelayMs(error) <= 5000,
  retryDelay: (_failureCount: number, error: Error) => retryDelayMs(error),
} satisfies Pick<CreateQueryOptions, "networkMode" | "retry" | "retryDelay">;
