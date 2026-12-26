import { z } from "zod";

import { getLocale, type Locale } from "#lib/paraglide/runtime.js";
import { displayLanguageCode } from "$logic/shared/display-language.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { observeMaintenance } from "../../../../shared/src/browser/maintenance.js";
import { organizationInvitationEmailRejected } from "../../../../shared/src/types/organization-roster.js";
import {
  ApiRequestError,
  InvitationEmailRejectedError,
  ParticipantRestrictedError,
} from "./api-request-error.js";
import { type Client, createClient } from "./generated/client/index.js";

const acceptLanguage = "Accept-Language";
const restrictionError = z.strictObject({
  code: z.literal("participant_restricted"),
  restriction: z.enum(["all", "contributions"]),
});

export function apiLanguageHeaders(locale: Locale) {
  return { [acceptLanguage]: displayLanguageCode(locale) };
}

// Shared endpoints also serve clients that use the saved account locale.
export function readerLanguageHeaders(locale: Locale) {
  return {
    ...apiLanguageHeaders(locale),
    "x-agora-display-language-source": "request",
  };
}

function httpError(response: Response) {
  return new ApiRequestError({
    kind: "http",
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
  });
}

async function discardErrorBody(response: Response) {
  try {
    await response.body?.cancel();
  } catch {
    return;
  }
}

/** Bound one SDK read, including device signing and consuming the body. */
export async function boundedRead<T>({
  client,
  signal,
  read,
}: {
  client: Client;
  signal: AbortSignal;
  read: (options: {
    client: Client;
    signal: AbortSignal;
    fetch: typeof globalThis.fetch;
    throwOnError: true;
  }) => Promise<T>;
}): Promise<T> {
  throwIfAborted(signal);
  const transport = client.getConfig().fetch;
  if (!transport) throw new Error("Missing configured API transport");
  const attempt = new AbortController();
  let failure: ApiRequestError | undefined;
  const stop = () => {
    attempt.abort();
  };
  // A device key lookup may still be pending before fetch can observe abort.
  const stopped = new Promise<never>((_, reject) => {
    attempt.signal.onabort = () => {
      reject(failure ?? new ApiRequestError({ kind: "network" }));
    };
  });
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, 8_000);
  try {
    const pending = read({
      client,
      signal: attempt.signal,
      throwOnError: true,
      async fetch(input, init) {
        const response = await transport(input, init);
        // The SDK waits for error bodies. A stalled body must not erase a
        // confirmed denial or the server's Retry-After instruction.
        if (!response.ok) failure = httpError(response);
        return response;
      },
    });
    return await Promise.race([pending, stopped]);
  } catch (error) {
    throwIfAborted(signal);
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    attempt.signal.onabort = null;
  }
}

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
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : undefined);
      try {
        const response = await fetch(input, init);
        if (response.status === 503) {
          observeMaintenance({
            status: response.status,
            marker: response.headers.get("X-Agora-Maintenance"),
            origin,
          });
        }
        return response;
      } catch (cause) {
        if (signal) throwIfAborted(signal);
        if (cause instanceof TypeError) {
          throw new ApiRequestError({ kind: "network" });
        }
        throw cause;
      }
    },
    credentials: "omit",
    redirect: "error",
  });

  client.interceptors.request.use((request) => {
    // Localized queries pin the language in their key, including on retries.
    // Other calls use the current route, even on a long-lived browser client.
    if (!request.headers.has(acceptLanguage)) {
      request.headers.set(acceptLanguage, displayLanguageCode(getLocale()));
    }
    return request;
  });

  if (authorizationFor) {
    client.interceptors.request.use(async (request, options) => {
      if (new URL(request.url).origin !== origin) {
        throw new Error("Unexpected API origin for authorization");
      }
      if (!options.security?.some(({ scheme }) => scheme === "bearer"))
        return request;
      const authorization = await authorizationFor(request);
      throwIfAborted(request.signal);
      if (authorization !== undefined) {
        request.headers.set("Authorization", authorization);
      }
      return request;
    });
  }

  client.interceptors.response.use((response, request, options) => {
    throwIfAborted(request.signal);
    if (response.status === 429 || response.status === 503) {
      void discardErrorBody(response);
      throw httpError(response);
    }
    if (!response.ok) return response;
    const mediaType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (response.status === 204 && !options.responseValidator) return response;
    if (response.status !== 200 || mediaType === "text/html")
      throw new ApiRequestError({ kind: "invalid-response" });
    if (options.responseValidator) {
      if (
        response.body === null ||
        response.headers.get("content-length") === "0" ||
        !(mediaType === "application/json" || mediaType?.endsWith("+json"))
      ) {
        throw new ApiRequestError({ kind: "invalid-response" });
      }
      options.parseAs = "json";
    }
    return response;
  });

  client.interceptors.error.use((cause, response, request) => {
    if (request?.signal.aborted)
      return request.signal.reason ?? new DOMException("Aborted", "AbortError");
    if (!response) return cause;
    if (response.status === 403) {
      const rejection = restrictionError.safeParse(cause);
      if (rejection.success)
        return new ParticipantRestrictedError(rejection.data.restriction);
    }
    if (
      response.status === 422 &&
      request &&
      new URL(request.url).pathname ===
        "/api/v1/organization/invitations/create"
    ) {
      const rejection = organizationInvitationEmailRejected.safeParse(cause);
      if (rejection.success)
        return new InvitationEmailRejectedError(rejection.data.status);
    }
    if (response.ok && response.bodyUsed && cause instanceof TypeError)
      return new ApiRequestError({ kind: "network" });
    return response.ok
      ? new ApiRequestError({ kind: "invalid-response" })
      : httpError(response);
  });

  return client;
}
