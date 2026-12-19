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

export async function sendWrite({
  write,
  signal,
}: {
  write: () => Promise<unknown>;
  signal: AbortSignal;
}): Promise<"acknowledged" | "uncertain"> {
  throwIfAborted(signal);
  try {
    await write();
    return "acknowledged";
  } catch (error) {
    if (signal.aborted || !isUncertainWrite(error)) throw error;
    return "uncertain";
  }
}

interface OutcomeRead<T> {
  read: () => Promise<T>;
  signal: AbortSignal;
  onReadError: (error: unknown) => void;
}

export async function recheckWrite<T>({
  read,
  signal,
  onReadError,
}: OutcomeRead<T>): Promise<T | undefined> {
  throwIfAborted(signal);
  try {
    return await readUncachedOutcome({ signal, read });
  } catch (error) {
    if (!signal.aborted) onReadError(error);
    return undefined;
  }
}

/** For submissions where acknowledgment alone is sufficient. */
export async function confirmWrite({
  write,
  ...outcome
}: OutcomeRead<boolean> & {
  write?: () => Promise<unknown>;
}): Promise<boolean> {
  if (
    write &&
    (await sendWrite({ write, signal: outcome.signal })) === "acknowledged"
  )
    return true;
  return (await recheckWrite(outcome)) ?? false;
}
