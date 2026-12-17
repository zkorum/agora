import { SessionChangedError } from "./session-changed-error.js";

export function checkOrganizationReadSignal(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
}

// Check every attempt, including retries, before signing and before applying
// either data or a denial to the account's cache.
export function assertOrganizationReader({
  signal,
  userId,
  getUserId,
}: {
  signal: AbortSignal;
  userId: string;
  getUserId: () => string | undefined;
}) {
  checkOrganizationReadSignal(signal);
  if (getUserId() !== userId) throw new SessionChangedError();
}
