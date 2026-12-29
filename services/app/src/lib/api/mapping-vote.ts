import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { readerLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationParticipantMappingBallot,
  postApiV1ConversationParticipantMappingTurn,
  postApiV1ConversationParticipantMappingVotes,
  postApiV1OpinionFetchPage,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationParticipantFeedbackResponse,
  PostApiV1OpinionFetchPageData,
  PostApiV1OpinionFetchPageResponse,
} from "./generated/types.gen.js";
import { readUncachedOutcome, safeReadRetry } from "./safe-read-retry.js";

export const MAX_MAPPING_OPINION_EXCLUSIONS = 100;

export type MappingOpinion = PostApiV1OpinionFetchPageResponse["items"][number];
// A live removal replaces an already displayed row, never a server response.
// A fresh page naturally drops these slots, including their measured heights.
export interface OpinionNotice extends Pick<
  MappingOpinion,
  "opinionSlugId" | "createdAt" | "isEdited"
> {
  voting: boolean;
  height: number;
  notice: "deleted" | "loading" | "failed" | "unavailable";
  authorUnlinked?: boolean;
  previousSourceVersion?: string;
}
export type OpinionSlot = MappingOpinion | OpinionNotice;
export function unlinkOpinionAuthor(slot: OpinionSlot): OpinionSlot {
  return "notice" in slot
    ? { ...slot, authorUnlinked: true }
    : { ...slot, username: "", management: undefined };
}

type OpinionPage = Omit<PostApiV1OpinionFetchPageResponse, "items"> & {
  items: OpinionSlot[];
  startedAt: number;
};
export type FeedbackPage = Omit<
  PostApiV1ConversationParticipantFeedbackResponse,
  "items"
> & {
  items: (
    | Exclude<
        PostApiV1ConversationParticipantFeedbackResponse["items"][number],
        { kind: "opinion" }
      >
    | { kind: "opinion"; opinion: OpinionSlot }
  )[];
};

// Stop pre-event responses from restoring old wording. Only the current
// reader's visible pages need to retain a position; other views start fresh.
export function invalidateOpinionSources({
  cache,
  conversationSlugId,
  viewerId,
}: {
  cache: QueryClient;
  conversationSlugId: string;
  viewerId: string | undefined;
}) {
  const feedback = ["contribution-submissions", viewerId, conversationSlugId];
  for (const queryKey of [
    mappingOpinionPageQueryPrefix(conversationSlugId),
    [...feedback, "mine"],
    [...feedback, "history"],
  ]) {
    void cache.cancelQueries({ queryKey });
    void cache.resetQueries({
      queryKey,
      predicate: (query) => !query.isActive() || !query.state.data,
    });
  }
  void cache.resetQueries({ queryKey: [...feedback, "decision"] });
}

export function replaceOpinionSlots({
  cache,
  conversationSlugId,
  viewerId,
  replace,
  pinned,
}: {
  cache: QueryClient;
  conversationSlugId: string;
  viewerId: string | undefined;
  replace: (item: OpinionSlot) => OpinionSlot;
  pinned?: { item: MappingOpinion; feedback: boolean };
}) {
  const list = [...mappingOpinionPageQueryPrefix(conversationSlugId), viewerId];
  const feedback = ["contribution-submissions", viewerId, conversationSlugId];
  // Returning undefined from the updater leaves unrelated data, timestamps
  // and any outstanding Retry state alone.
  cache.setQueriesData<InfiniteData<OpinionPage>>(
    { queryKey: list, type: "active" },
    (data) => {
      if (!data) return;
      let changed = false;
      const pages = data.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => {
          const slot = replace(item);
          if (slot !== item) changed = true;
          return slot;
        }),
      }));
      if (
        pinned &&
        !pinned.feedback &&
        pages[0] &&
        !pages[0].items.some(
          (item) => item.opinionSlugId === pinned.item.opinionSlugId,
        )
      ) {
        pages[0].items.unshift(replace(pinned.item));
        changed = true;
      }
      return changed ? { ...data, pages } : undefined;
    },
  );
  for (const view of ["mine", "history"]) {
    const queryKey = [...feedback, view];
    cache.setQueriesData<InfiniteData<FeedbackPage>>(
      { queryKey, type: "active" },
      (data) => {
        if (!data) return;
        let changed = false;
        const pages = data.pages.map((page) => ({
          ...page,
          items: page.items.map((card) => {
            if (card.kind !== "opinion") return card;
            const opinion = replace(card.opinion);
            if (opinion === card.opinion) return card;
            changed = true;
            return { ...card, opinion };
          }),
        }));
        if (
          pinned?.feedback &&
          pages[0] &&
          !pages[0].items.some(
            (card) =>
              card.kind === "opinion" &&
              card.opinion.opinionSlugId === pinned.item.opinionSlugId,
          )
        ) {
          pages[0].items.unshift({
            kind: "opinion",
            opinion: replace(pinned.item),
          });
          changed = true;
        }
        return changed ? { ...data, pages } : undefined;
      },
    );
  }
}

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
    getNextPageParam: (page: OpinionPage) => page.nextCursor,
    async queryFn({
      client: cache,
      pageParam,
      signal,
    }: {
      client: QueryClient;
      pageParam: PageRequest["cursor"];
      signal: AbortSignal;
    }): Promise<OpinionPage> {
      if (!client) throw new Error("Missing Mapping read client");
      try {
        const startedAt = performance.now();
        const { data } = await postApiV1OpinionFetchPage({
          client,
          body: pageRequest({ conversationSlugId, filter, cursor: pageParam }),
          headers: readerLanguageHeaders(locale),
          signal,
          cache: "no-store",
          throwOnError: true,
        });
        return { ...data, startedAt };
      } catch (error) {
        // A later network failure must not bring back pages denied on an
        // earlier read. Discard the cursor too, so Retry starts at page one.
        if (!signal.aborted && denied(error))
          cache.setQueryData<InfiniteData<OpinionPage>>(queryKey, {
            pages: [],
            pageParams: [],
          });
        throw error;
      }
    },
  });
}

export function mappingBallotOptions({
  opinionSlugIds,
  client,
  conversationSlugId,
  viewerId,
  active,
}: {
  opinionSlugIds: () => readonly string[];
  client: Client | undefined;
  conversationSlugId: string;
  viewerId: string | undefined;
  active: boolean;
}) {
  return queryOptions({
    queryKey: ["mapping-votes", conversationSlugId, viewerId],
    enabled: active && client !== undefined,
    notifyOnChangeProps: "all",
    gcTime: 0,
    ...safeReadRetry,
    refetchOnReconnect: true,
    async queryFn({ signal }) {
      if (!client) throw new Error("Missing Mapping ballot reader");
      const startedAt = performance.now();
      const requested = new Set<string>();
      if (viewerId) {
        for (const slug of opinionSlugIds()) {
          requested.add(slug);
          if (requested.size === MAX_MAPPING_OPINION_EXCLUSIONS) break;
        }
      }
      try {
        const { data } = await postApiV1ConversationParticipantMappingBallot({
          client,
          body: {
            conversationSlugId,
            includeVotes: !!viewerId,
            opinionSlugIds: [...requested],
          },
          signal,
          cache: "no-store",
          throwOnError: true,
        });
        return { startedAt, requested, ...data };
      } catch (error) {
        if (!signal.aborted && denied(error)) return null;
        throw error;
      }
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
      const { data } = await postApiV1ConversationParticipantMappingTurn({
        client,
        body: {
          conversationSlugId,
          order,
          excludedOpinionSlugIds: [...excludedOpinionSlugIds],
        },
        headers: readerLanguageHeaders(locale),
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
  opinionSlugIds: string[];
  client: Client;
  conversationSlugId: string;
  signal: AbortSignal;
}) {
  return await readUncachedOutcome({
    signal,
    read: async () => {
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
        if (!signal.aborted && denied(error)) return null;
        throw error;
      }
    },
  });
}
