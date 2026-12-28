import type {
  CreateQueryOptions,
  CreateQueryResult,
} from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";

const transientStatuses = new Set([408, 429, 500, 502, 503, 504]);

// Without cached data, TanStack switches back to pending during a retry.
// Keep the focused Retry control mounted instead of restoring the first-load UI.
export function showReadRetry(
  query: Pick<CreateQueryResult, "isError" | "isPending" | "errorUpdateCount">,
): boolean {
  return query.isError || (query.isPending && query.errorUpdateCount > 0);
}

type RetryableRead = Pick<
  CreateQueryResult,
  "isError" | "isPending" | "errorUpdateCount" | "isFetching" | "refetch"
>;

export function groupedReadRetry(
  reads: readonly (RetryableRead | undefined)[],
) {
  const failed = reads
    .filter((read) => read !== undefined)
    .filter(showReadRetry);
  if (!failed.length) return undefined;
  return {
    loading: failed.some((read) => read.isFetching),
    retry() {
      for (const read of failed) void read.refetch({ cancelRefetch: false });
    },
  };
}

export function isTransientReadFailure(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.failure.kind === "network" ||
      (error.failure.kind === "http" &&
        transientStatuses.has(error.failure.status)))
  );
}

export function retryAfterMs(error: unknown): number | undefined {
  if (error instanceof ApiRequestError && error.failure.kind === "http") {
    const value = error.failure.retryAfter;
    if (value !== null) {
      if (/^\d+$/.test(value)) return Number(value) * 1000;
      const time = Date.parse(value);
      if (Number.isFinite(time)) return Math.max(0, time - Date.now());
    }
  }
}

export function retryDelayMs(error: Error): number {
  return retryAfterMs(error) ?? 500;
}

export const safeReadRetry = {
  // Make manual Retry a real attempt even when the browser's online hint is stale.
  networkMode: "always",
  retry: (failureCount: number, error: Error) =>
    failureCount === 0 &&
    isTransientReadFailure(error) &&
    // If the server asks for a longer wait, give control back to the section.
    retryDelayMs(error) <= 5000,
  retryDelay: (_failureCount: number, error: Error) => retryDelayMs(error),
} satisfies Pick<CreateQueryOptions, "networkMode" | "retry" | "retryDelay">;

export async function waitForRead({
  delayMs,
  signal,
}: {
  delayMs: number;
  signal: AbortSignal;
}): Promise<void> {
  throwIfAborted(signal);
  await new Promise<void>((resolve) => {
    const timer = setTimeout(finish, delayMs);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish);
  });
  throwIfAborted(signal);
}

export async function readUncachedOutcome<T>({
  read,
  signal,
  retryRateLimit = true,
}: {
  read: () => Promise<T>;
  signal: AbortSignal;
  retryRateLimit?: boolean;
}): Promise<T> {
  throwIfAborted(signal);
  try {
    return await read();
  } catch (error) {
    if (
      signal.aborted ||
      (!retryRateLimit && hasHttpStatus(error, 429)) ||
      !(error instanceof Error) ||
      !safeReadRetry.retry(0, error)
    )
      throw error;
    await waitForRead({ delayMs: retryDelayMs(error), signal });
    throwIfAborted(signal);
    return await read();
  } finally {
    throwIfAborted(signal);
  }
}
