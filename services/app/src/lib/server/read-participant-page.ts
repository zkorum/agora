import { setTimeout as delay } from "node:timers/promises";

import { ApiRequestError } from "#lib/api/api-request-error.js";
import { safeReadRetry } from "#lib/api/safe-read-retry.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";

// Bound the wait for the first HTML. A confirmed denial is a page result;
// undefined leaves the section available for a browser retry.
export async function readParticipantPage<T>({
  request,
  read,
}: {
  request: Request;
  read: (signal: AbortSignal) => Promise<T>;
}): Promise<T | undefined> {
  for (let failures = 0; ; failures++) {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(1500)]);
    try {
      return await read(signal);
    } catch (cause) {
      throwIfAborted(request.signal);
      const failure = signal.aborted
        ? new ApiRequestError({ kind: "network" })
        : cause;
      if (
        !(failure instanceof Error) ||
        !safeReadRetry.retry(failures, failure)
      )
        return undefined;
      const retryDelay = safeReadRetry.retryDelay(failures, failure);
      if (retryDelay > 500) return undefined;
      await delay(retryDelay, undefined, { signal: request.signal });
    }
  }
}
