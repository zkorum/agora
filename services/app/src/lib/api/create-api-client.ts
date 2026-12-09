import { ApiRequestError } from "./api-request-error.js";
import { createClient } from "./generated/client/index.js";

export function createApiClient({
  apiOrigin,
  fetch,
  authorizationFor,
}: {
  apiOrigin: URL;
  fetch: typeof globalThis.fetch;
  authorizationFor?: (request: Request) => Promise<string | undefined>;
}) {
  const origin = apiOrigin.origin;
  const client = createClient({
    baseUrl: origin,
    fetch: async (input, init) => {
      try {
        return await fetch(input, init);
      } catch (cause) {
        if (
          cause instanceof TypeError &&
          !(input instanceof Request && input.signal.aborted) &&
          !init?.signal?.aborted
        ) {
          throw new ApiRequestError({ kind: "network" });
        }
        throw cause;
      }
    },
    credentials: "omit",
    redirect: "error",
  });

  if (authorizationFor) {
    client.interceptors.request.use(async (request, options) => {
      if (new URL(request.url).origin !== origin) {
        throw new Error("Unexpected API origin for authorization");
      }
      if (!options.security?.some(({ scheme }) => scheme === "bearer"))
        return request;
      const authorization = await authorizationFor(request);
      if (authorization !== undefined) {
        request.headers.set("Authorization", authorization);
      }
      return request;
    });
  }

  client.interceptors.response.use((response, _request, options) => {
    // The SDK skips Zod for non-JSON and explicitly empty responses.
    if (response.ok && options.responseValidator) {
      const mediaType = response.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase();
      if (
        response.status === 204 ||
        response.headers.get("content-length") === "0" ||
        !(mediaType === "application/json" || mediaType?.endsWith("+json"))
      ) {
        throw new Error("Expected a JSON payload from the API");
      }
      options.parseAs = "json";
    }
    return response;
  });

  client.interceptors.error.use((cause, response, request) => {
    if (!response || request?.signal.aborted) return cause;
    // Provider response bodies and Zod errors may carry private values.
    // Expose only the classification needed for retry and reconciliation.
    return new ApiRequestError(
      response.ok
        ? { kind: "invalid-response" }
        : {
            kind: "http",
            status: response.status,
            retryAfter: response.headers.get("retry-after"),
          },
    );
  });

  return client;
}
