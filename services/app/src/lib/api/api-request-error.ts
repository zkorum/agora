type RequestFailure =
  | { kind: "network" }
  | { kind: "invalid-response" }
  | { kind: "http"; status: number; retryAfter: string | null };

export class ApiRequestError extends Error {
  readonly failure: RequestFailure;
  readonly receivedAt = Date.now();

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

export class ParticipantRestrictedError extends ApiRequestError {
  constructor(readonly restriction: "all" | "contributions") {
    super({ kind: "http", status: 403, retryAfter: null });
  }
}

export class InvitationEmailRejectedError extends ApiRequestError {
  constructor(readonly status: "invalid" | "disposable") {
    super({ kind: "http", status: 422, retryAfter: null });
  }
}

export function httpStatus(error: unknown): number | undefined {
  if (error instanceof ApiRequestError && error.failure.kind === "http")
    return error.failure.status;
}

export function hasHttpStatus(
  error: unknown,
  expected: number | readonly number[],
): boolean {
  const status = httpStatus(error);
  return typeof expected === "number"
    ? status === expected
    : status !== undefined && expected.includes(status);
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
