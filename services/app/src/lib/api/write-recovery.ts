import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
import { readUncachedOutcome } from "./safe-read-retry.js";

export const ballotTiming = { slowWriteMs: 2_000, requestTimeoutMs: 5_000 };

export async function boundedBallotRequest<T>({
  signal,
  request,
}: {
  signal: AbortSignal;
  request: (signal: AbortSignal) => Promise<T>;
}) {
  const controller = new AbortController();
  const stop = () => {
    controller.abort();
  };
  throwIfAborted(signal);
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, ballotTiming.requestTimeoutMs);
  try {
    return await request(controller.signal);
  } catch (error) {
    throwIfAborted(signal);
    if (controller.signal.aborted)
      throw new ApiRequestError({ kind: "network" });
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/** Capture the receipt before calling this. Only the read can be retried,
 * including on a later explicit Check again (omit write). */
export async function confirmWrite({
  write,
  read,
  signal,
  onReadError,
}: {
  write?: () => Promise<unknown>;
  read: () => Promise<boolean>;
  signal: AbortSignal;
  onReadError: (error: unknown) => void;
}): Promise<boolean> {
  throwIfAborted(signal);
  if (write) {
    try {
      await write();
      return true;
    } catch (error) {
      if (signal.aborted || !isUncertainWrite(error)) throw error;
    }
  }
  try {
    return await readUncachedOutcome({ signal, read });
  } catch (error) {
    if (!signal.aborted) onReadError(error);
    return false;
  }
}
