import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantMappingVotes,
  postApiV1OpinionFetchPage,
  postApiV1OpinionNextUnanswered,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OpinionFetchPageData,
  PostApiV1OpinionFetchPageResponse,
} from "./generated/types.gen.js";
import { readUncachedOutcome, safeReadRetry } from "./safe-read-retry.js";

// Keep in step with the next-unanswered request limit.
export const MAX_MAPPING_OPINION_EXCLUSIONS = 100;

export type MappingOpinion = PostApiV1OpinionFetchPageResponse["items"][number];
type PageRequest = PostApiV1OpinionFetchPageData["body"];
type Filter = Exclude<PageRequest["filter"], "hidden">;

function pageRequest({
  conversationSlugId,
  filter,
  cursor,
}: {
  conversationSlugId: string;
  filter: Filter;
  cursor: PageRequest["cursor"];
}): PageRequest {
  if (filter === "discover" && (!cursor || cursor.kind === "discover"))
    return { conversationSlugId, filter, cursor };
  if (filter === "my_votes" && (!cursor || cursor.kind === "votes"))
    return { conversationSlugId, filter, cursor };
  if (
    filter !== "discover" &&
    filter !== "my_votes" &&
    (!cursor || cursor.kind === "created")
  )
    return { conversationSlugId, filter, cursor };
  throw new Error("Unexpected Mapping page cursor");
}

export function mappingOpinionPageQueryPrefix(conversationSlugId: string) {
  return ["mapping-opinion-page", conversationSlugId];
}

function denied(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404, 410]);
}

export function mappingOpinionPageOptions({
  filter,
  client,
  conversationSlugId,
  locale,
  viewerId,
  active,
}: {
  filter: Filter;
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
  viewerId: string | undefined;
  active: boolean;
}) {
  const queryKey = [
    ...mappingOpinionPageQueryPrefix(conversationSlugId),
    viewerId,
    locale,
    filter,
  ];
  return infiniteQueryOptions({
    queryKey,
    meta: { participantMethodReportSlugId: conversationSlugId },
    enabled: active && client !== undefined,
    gcTime: 300_000,
    ...safeReadRetry,
    refetchOnReconnect: true,
    initialPageParam: null,
    getNextPageParam: (page: PostApiV1OpinionFetchPageResponse) =>
      page.nextCursor,
    async queryFn({
      client: cache,
      pageParam,
      signal,
    }: {
      client: QueryClient;
      pageParam: PageRequest["cursor"];
      signal: AbortSignal;
    }) {
      if (!client) throw new Error("Missing Mapping read client");
      try {
        const { data } = await postApiV1OpinionFetchPage({
          client,
          body: pageRequest({ conversationSlugId, filter, cursor: pageParam }),
          headers: apiLanguageHeaders(locale),
          signal,
          cache: "no-store",
          throwOnError: true,
        });
        return data;
      } catch (error) {
        // A later network failure must not bring back pages denied on an
        // earlier read. Discard the cursor too, so Retry starts at page one.
        if (!signal.aborted && denied(error))
          cache.setQueryData<InfiniteData<PostApiV1OpinionFetchPageResponse>>(
            queryKey,
            { pages: [], pageParams: [] },
          );
        throw error;
      }
    },
  });
}

export function mappingVotesOptions({
  client,
  conversationSlugId,
  viewerId,
  active,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  viewerId: string | undefined;
  active: boolean;
}) {
  return queryOptions({
    queryKey: ["mapping-votes", conversationSlugId, viewerId],
    enabled: active && client !== undefined && viewerId !== undefined,
    // Vote history can finish before the statement cards first observe it.
    notifyOnChangeProps: "all",
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: true,
    async queryFn({ signal }) {
      if (!client || !viewerId) throw new Error("Missing Mapping vote reader");
      const startedAt = performance.now();
      const votes = await fetchMappingVotes({
        client,
        conversationSlugId,
        signal,
      });
      return votes === null ? null : { startedAt, votes };
    },
  });
}

export function mappingOpinionQueryPrefix(conversationSlugId: string) {
  return ["mapping-next-opinion", conversationSlugId];
}

export function nextMappingOpinionOptions({
  order,
  client,
  conversationSlugId,
  locale,
  viewerId,
  active,
  excludedOpinionSlugIds,
}: {
  order: "new" | "discover";
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
  viewerId: string | undefined;
  active: boolean;
  excludedOpinionSlugIds: readonly string[];
}) {
  return queryOptions({
    queryKey: [
      ...mappingOpinionQueryPrefix(conversationSlugId),
      viewerId,
      locale,
      order,
      excludedOpinionSlugIds,
    ],
    enabled: active && client !== undefined,
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: true,
    async queryFn({ signal }) {
      if (!client) throw new Error("Missing Mapping read client");
      const { data } = await postApiV1OpinionNextUnanswered({
        client,
        body: {
          conversationSlugId,
          order,
          excludedOpinionSlugIds: [...excludedOpinionSlugIds],
        },
        headers: apiLanguageHeaders(locale),
        signal,
        cache: "no-store",
        throwOnError: true,
      });
      return data;
    },
  });
}

export async function readPersistedMappingVotes({
  opinionSlugIds,
  client,
  conversationSlugId,
  signal,
}: {
  opinionSlugIds?: string[];
  client: Client;
  conversationSlugId: string;
  signal: AbortSignal;
}) {
  return await readUncachedOutcome({
    signal,
    read: () =>
      fetchMappingVotes({ client, conversationSlugId, signal, opinionSlugIds }),
  });
}

async function fetchMappingVotes({
  opinionSlugIds,
  client,
  conversationSlugId,
  signal,
}: {
  opinionSlugIds?: string[];
  client: Client;
  conversationSlugId: string;
  signal: AbortSignal;
}) {
  try {
    const { data } = await postApiV1ConversationParticipantMappingVotes({
      client,
      body: { conversationSlugId, opinionSlugIds },
      signal,
      cache: "no-store",
      throwOnError: true,
    });
    return data;
  } catch (error) {
    // Both history and targeted confirmation use the same authorization.
    // An empty array would instead mean a successful read with no votes.
    if (!signal.aborted && denied(error)) return null;
    throw error;
  }
}
