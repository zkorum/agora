import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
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
  data: PostApiV1ProjectParticipantPageFetchResponse;
}
interface Conversations {
  kind: "conversations";
  data: PostApiV1ProjectParticipantPageConversationsFetchResponse;
}
interface Unavailable {
  kind: "unavailable";
}
type ProjectRead =
  Overview | Conversations | Unavailable | { kind: "initial-failure" };
export type InitialParticipantProject =
  | { kind: "loaded"; page: Overview | Unavailable; updatedAt: number }
  | { kind: "failed" }
  | { kind: "client-navigation" };

function isProjectDenied(cause: unknown) {
  return hasHttpStatus(cause, [401, 403, 404, 410]);
}

// An invitation remains readable after unlisting. Keep its cached summaries
// usable offline, but discard identifiers and counts from its listed cards.
export function refreshProjectInvitation({
  cache,
  projectAddress,
  directoryVisibility,
}: {
  cache: QueryClient;
  projectAddress: string;
  directoryVisibility: "listed" | "unlisted";
}) {
  const filters = { queryKey: ["participant-project-page", projectAddress] };
  if (directoryVisibility === "unlisted") {
    void cache.cancelQueries(filters);
    cache.setQueriesData<InfiniteData<ProjectRead>>(
      filters,
      (entry) =>
        entry && {
          ...entry,
          pages: entry.pages.map((page) => {
            if (!("data" in page)) return page;
            const conversations = page.data.conversations.map((card) => {
              if (!card.isIndexed) return card;
              const {
                conversationSlugId: _id,
                stats: _stats,
                ...summary
              } = card;
              return { ...summary, isIndexed: false as const };
            });
            const data = { conversations, nextCursor: page.data.nextCursor };
            return page.kind === "overview"
              ? {
                  kind: page.kind,
                  data: { ...data, project: page.data.project },
                }
              : { kind: page.kind, data };
          }),
        },
    );
  }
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
  try {
    const { data } = await postApiV1ProjectParticipantPageFetch({
      client,
      headers: apiLanguageHeaders(locale),
      body: { projectAddress },
      signal,
      throwOnError: true,
    });
    return { kind: "overview", data };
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
  userId,
}: {
  client: Client | undefined;
  projectAddress: string;
  locale: Locale;
  search: string;
  userId?: string;
}) {
  const addressKey = ["participant-project-page", projectAddress];
  return infiniteQueryOptions({
    queryKey: userId
      ? [...addressKey, userId, locale, search]
      : [...addressKey, locale, search],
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
                search: search || undefined,
                cursor: pageParam,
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
        if (!isProjectDenied(cause)) throw cause;
      }

      // Stop even an in-flight append: it would otherwise put the old pages
      // back alongside the denial. Admission is independent of locale/search.
      signal.throwIfAborted();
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
    getNextPageParam: (lastPage) =>
      "data" in lastPage ? lastPage.data.nextCursor : undefined,
    ...safeReadRetry,
  });
}

function firstPageCursor(): Conversations["data"]["nextCursor"] {
  return undefined;
}
