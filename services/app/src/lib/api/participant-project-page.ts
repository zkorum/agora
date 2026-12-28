import {
  type InfiniteData,
  infiniteQueryOptions,
  type Query,
  type QueryClient,
  replaceEqualDeep,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { browser } from "$app/env";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import type { SSEEventDataByType } from "../../../../shared/src/types/sse.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders, boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectParticipantPageConversationsFetch,
  postApiV1ProjectParticipantPageFetch,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectParticipantPageConversationsFetchResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

interface Overview {
  kind: "overview";
  readStartedAt: number;
  data: PostApiV1ProjectParticipantPageFetchResponse;
}
interface Conversations {
  kind: "conversations";
  data: PostApiV1ProjectParticipantPageConversationsFetchResponse;
}
interface Unavailable {
  kind: "unavailable";
}
export type ProjectRead =
  Overview | Conversations | Unavailable | { kind: "initial-failure" };
export type InitialParticipantProject =
  | { kind: "loaded"; page: Overview | Unavailable; updatedAt: number }
  | { kind: "failed" }
  | { kind: "client-navigation" };

function isProjectDenied(cause: unknown) {
  return hasHttpStatus(cause, [401, 403, 404, 410]);
}

type ProjectCard = Conversations["data"]["conversations"][number];

type ProjectStats = SSEEventDataByType["project_stats_updated"];

export function applyProjectStats({
  cache,
  query,
  stats,
}: {
  cache: QueryClient;
  query: Query;
  stats: ProjectStats;
}) {
  const entry = cache.getQueryData<InfiniteData<ProjectRead>>(query.queryKey);
  const first = entry?.pages[0];
  if (!entry || !first || !("data" in first)) return;
  if (
    first.kind === "overview"
      ? first.data.project.sourceVersion !== stats.sourceVersion ||
        first.data.project.directoryVisibility === "unlisted"
      : query.queryKey[5] !== stats.sourceVersion
  )
    return;
  const { participationCount, voteCount, conversationCount } = stats;
  const updates = new Map(
    stats.cards.map((card) => [card.contentVersion, card]),
  );
  const pages = entry.pages.map((page): ProjectRead => {
    if (!("data" in page)) return page;
    const conversations = page.data.conversations.map((card) => {
      if (!card.isIndexed || card.method !== "polis") return card;
      const update = updates.get(card.contentVersion);
      if (!update) return card;
      const { participantCount, opinionCount } = update;
      return { ...card, stats: { participantCount, opinionCount } };
    });
    if (page.kind === "conversations")
      return { ...page, data: { ...page.data, conversations } };
    return {
      ...page,
      data: {
        ...page.data,
        conversations,
        project: {
          ...page.data.project,
          participationCount,
          voteCount,
          conversationCount,
        },
      },
    };
  });
  const updated = replaceEqualDeep(entry.pages, pages);
  if (updated !== entry.pages)
    query.setState({ data: { ...entry, pages: updated } });
}

function invitationSummary(card: ProjectCard): ProjectCard {
  if (!card.isIndexed) return card;
  const { conversationSlugId: _id, stats: _stats, ...summary } = card;
  return { ...summary, isIndexed: false };
}

export function refreshProjectInvitation({
  cache,
  projectAddress,
  directoryVisibility,
  publicSlug,
}: {
  cache: QueryClient;
  projectAddress: string;
  directoryVisibility: "listed" | "unlisted";
  publicSlug: string | undefined;
}) {
  const filters = { queryKey: ["participant-project-page", projectAddress] };
  const listed = directoryVisibility === "listed";
  void cache.cancelQueries(filters);
  cache.setQueriesData<InfiniteData<ProjectRead>>(
    filters,
    (entry) =>
      entry && {
        ...entry,
        pages: entry.pages.map((page) => {
          if (!("data" in page)) return page;
          if (listed && page.kind === "conversations") return page;
          const conversations = listed
            ? page.data.conversations
            : page.data.conversations.map(invitationSummary);
          if (page.kind === "conversations")
            return { ...page, data: { ...page.data, conversations } };
          const project = page.data.project;
          return {
            ...page,
            data: {
              ...page.data,
              conversations,
              project: {
                ...project,
                publicSlug,
                directoryVisibility,
                documentCount: listed ? project.documentCount : undefined,
              },
            },
          };
        }),
      },
  );
  void cache.invalidateQueries(filters);
}

export async function fetchParticipantProjectFirstPage({
  client,
  projectAddress,
  locale,
  signal,
}: {
  client: Client;
  projectAddress: string;
  locale: Locale;
  signal: AbortSignal;
}): Promise<Overview | Unavailable> {
  // Appending activity cards updates the query timestamp, but not the banner.
  const readStartedAt = browser ? performance.now() : 0;
  try {
    const { data } = await boundedRead({
      client,
      signal,
      read: (options) =>
        postApiV1ProjectParticipantPageFetch({
          ...options,
          headers: apiLanguageHeaders(locale),
          body: { projectAddress },
        }),
    });
    return { kind: "overview", data, readStartedAt };
  } catch (cause) {
    // The address is the only input on this operation. A malformed bookmark
    // is unavailable too; a rejected pagination cursor is a different case.
    if (isProjectDenied(cause) || hasHttpStatus(cause, 400))
      return { kind: "unavailable" };
    throw cause;
  }
}

export function participantProjectPageOptions({
  client,
  projectAddress,
  locale,
  search,
  expectedIdentity,
  userId,
}: {
  client: Client | undefined;
  projectAddress: string;
  locale: Locale;
  search: string;
  expectedIdentity?: string;
  userId?: string;
}) {
  const addressKey = ["participant-project-page", projectAddress];
  const readerKey = [...addressKey, userId, locale];
  const overviewKey = [...readerKey, ""];
  return infiniteQueryOptions({
    queryKey: search ? [...readerKey, search, expectedIdentity] : overviewKey,
    meta: userId ? { privateResultsUserId: userId } : undefined,
    staleTime: 30_000,
    refetchOnReconnect: true,
    initialPageParam: firstPageCursor(),
    queryFn: async ({
      client: cache,
      pageParam,
      signal,
    }): Promise<ProjectRead> => {
      if (!client) throw new Error("Missing participant project API origin");
      try {
        if (pageParam || search) {
          const { data } =
            await postApiV1ProjectParticipantPageConversationsFetch({
              client,
              headers: apiLanguageHeaders(locale),
              body: {
                projectAddress,
                expectedIdentity:
                  pageParam?.expectedIdentity ?? expectedIdentity,
                search: search || undefined,
                cursor: pageParam?.cursor,
              },
              signal,
              throwOnError: true,
            });
          return { kind: "conversations", data };
        }
        const page = await fetchParticipantProjectFirstPage({
          client,
          projectAddress,
          locale,
          signal,
        });
        if (page.kind !== "unavailable") return page;
      } catch (cause) {
        // A search without a cursor cannot recover from a changed claimant
        // by retrying the same identity. Re-read the address instead.
        if (search && !pageParam && hasHttpStatus(cause, 409)) {
          throwIfAborted(signal);
          void cache.invalidateQueries(
            { queryKey: overviewKey, exact: true },
            { cancelRefetch: false },
          );
        }
        if (!isProjectDenied(cause)) throw cause;
      }

      // Stop even an in-flight append: it would otherwise put the old pages
      // back alongside the denial. Admission is independent of locale/search.
      throwIfAborted(signal);
      void cache.cancelQueries({ queryKey: addressKey });
      cache.setQueriesData<InfiniteData<ProjectRead>>(
        { queryKey: addressKey },
        {
          pages: [{ kind: "unavailable" }],
          pageParams: [undefined],
        },
      );
      return { kind: "unavailable" };
    },
    getNextPageParam: (lastPage, [first]) => {
      if (!("data" in lastPage) || !lastPage.data.nextCursor) return;
      // During a refetch the cache still contains the previous overview.
      // Bind each continuation to the first page of this fetch instead.
      return {
        cursor: lastPage.data.nextCursor,
        expectedIdentity:
          first.kind === "overview"
            ? first.data.project.sourceVersion
            : expectedIdentity,
      };
    },
    ...safeReadRetry,
  });
}

function firstPageCursor():
  | {
      cursor: NonNullable<Conversations["data"]["nextCursor"]>;
      expectedIdentity: string | undefined;
    }
  | undefined {
  return undefined;
}
