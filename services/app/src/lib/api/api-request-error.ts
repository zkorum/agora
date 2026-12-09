type RequestFailure =
  | { kind: "network" }
  | { kind: "invalid-response" }
  | { kind: "http"; status: number; retryAfter: string | null };

export class ApiRequestError extends Error {
  readonly failure: RequestFailure;

  constructor(failure: RequestFailure) {
    super(
      failure.kind === "http"
        ? `API returned HTTP ${failure.status}`
        : failure.kind === "network"
          ? "API request could not reach the server"
          : "API response did not match the expected contract",
    );
    this.failure = failure;
  }
}

// A successful but unreadable response, a disconnect, or a server error
// cannot tell the caller whether the write committed.
export function isUncertainWrite(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false;
  const failure = error.failure;
  return (
    failure.kind !== "http" || failure.status === 408 || failure.status >= 500
  );
}
