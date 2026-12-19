import {
  matchQuery,
  type QueryFilters,
  type QueryFunctionContext,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { browser } from "$app/env";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders, createApiClient } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationPageBranded,
  postApiV1ConversationPageFetch,
} from "./generated/sdk.gen.js";
import type { PostApiV1ConversationPageFetchResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type ConversationPage = Omit<
  PostApiV1ConversationPageFetchResponse,
  "displayContent"
> & {
  readStartedAt: number;
  displayContent: Extract<
    PostApiV1ConversationPageFetchResponse["displayContent"],
    { status: "available" }
  >;
};

export type InitialConversationPage =
  | { kind: "loaded"; conversation: ConversationPage; updatedAt: number }
  | { kind: "standalone"; updatedAt: number }
  | { kind: "failed" }
  | { kind: "client-navigation" };

export type ConversationPageRead =
  | { kind: "available"; conversation: ConversationPage }
  | { kind: "standalone" }
  | { kind: "unavailable" }
  | { kind: "initial-failure" };

export function createPublicConversationPageClient(
  fetch: typeof globalThis.fetch,
) {
  const configuredOrigin: unknown = import.meta.env.VITE_API_ORIGIN;
  const origin =
    configuredOrigin ??
    (import.meta.env.DEV ? "http://127.0.0.1:8084" : undefined);
  if (typeof origin !== "string") return undefined;
  try {
    const apiOrigin = new URL(origin);
    if (
      !(
        apiOrigin.protocol === "https:" ||
        (import.meta.env.DEV && apiOrigin.protocol === "http:")
      ) ||
      apiOrigin.username ||
      apiOrigin.password ||
      apiOrigin.href !== `${apiOrigin.origin}/`
    )
      return undefined;
    return createApiClient({ apiOrigin, fetch });
  } catch {
    return undefined;
  }
}

export async function fetchConversationPage({
  client,
  conversationSlugId,
  publicSlug,
  locale,
  signal,
}: {
  client: Client;
  conversationSlugId: string;
  publicSlug?: string;
  locale: Locale;
  signal: AbortSignal;
}): Promise<Exclude<ConversationPageRead, { kind: "initial-failure" }>> {
  // The server snapshot predates every browser read, regardless of clock skew.
  const readStartedAt = browser ? performance.now() : 0;
  try {
    const options = {
      client,
      headers: apiLanguageHeaders(locale),
      signal,
      throwOnError: true as const,
    };
    let data: PostApiV1ConversationPageFetchResponse;
    if (publicSlug !== undefined) {
      const { data: result } = await postApiV1ConversationPageBranded({
        ...options,
        body: { conversationSlugId, publicSlug },
      });
      if (result.kind === "standalone") {
        if (result.conversationSlugId !== conversationSlugId)
          throw new ApiRequestError({ kind: "invalid-response" });
        return { kind: "standalone" };
      }
      data = result.conversation;
      if (data.publicProjectSlug !== publicSlug)
        throw new ApiRequestError({ kind: "invalid-response" });
    } else {
      ({ data } = await postApiV1ConversationPageFetch({
        ...options,
        body: { conversationSlugId },
      }));
    }
    if (
      data.conversationSlugId !== conversationSlugId ||
      data.displayContent.status !== "available"
    ) {
      throw new ApiRequestError({ kind: "invalid-response" });
    }
    return {
      kind: "available",
      conversation: {
        ...data,
        displayContent: data.displayContent,
        readStartedAt,
      },
    };
  } catch (error) {
    if (!hasHttpStatus(error, [400, 401, 403, 404, 410])) throw error;
    return { kind: "unavailable" };
  }
}

export function conversationPageQueryOptions({
  client,
  conversationSlugId,
  publicSlug,
  locale,
  userId,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  publicSlug?: string;
  locale: Locale;
  userId?: string;
}) {
  const addressKey =
    publicSlug === undefined
      ? ["conversation-page", conversationSlugId]
      : ["branded-conversation-page", publicSlug, conversationSlugId];
  const queryKey = userId
    ? [...addressKey, userId, locale]
    : [...addressKey, locale];
  return {
    queryKey,
    meta: { privateResultsUserId: userId },
    staleTime: 30_000,
    refetchOnReconnect: true,
    ...safeReadRetry,
    async queryFn({ client: cache, signal }: QueryFunctionContext) {
      if (!client) throw new Error("Missing public API configuration");
      const result = await fetchConversationPage({
        client,
        conversationSlugId,
        publicSlug,
        locale,
        signal,
      });
      if (result.kind === "unavailable" || result.kind === "standalone") {
        // A denied link is unavailable in every language. Replace the cached
        // data in the same turn as cancellation, before older callers resume.
        throwIfAborted(signal);
        const otherLocales = {
          queryKey: addressKey,
          predicate: (query) => !matchQuery({ queryKey, exact: true }, query),
        } satisfies QueryFilters;
        void cache.cancelQueries(otherLocales);
        cache.setQueriesData<ConversationPageRead>(otherLocales, result);
      }
      return result;
    },
  };
}
