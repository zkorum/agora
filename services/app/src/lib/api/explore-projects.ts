import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createPublicConversationPageClient } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  postApiV1ExploreProjectsPage,
  postApiV1ExploreProjectsShelves,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ExploreProjectsPageData,
  PostApiV1ExploreProjectsPageResponse,
  PostApiV1ExploreProjectsShelvesData,
  PostApiV1ExploreProjectsShelvesResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

type PageBody = PostApiV1ExploreProjectsPageData["body"];
export type ExploreProjectPageInput = PageBody;
type ShelvesBody = PostApiV1ExploreProjectsShelvesData["body"];
type ProjectPage = PostApiV1ExploreProjectsPageResponse;
type ProjectShelves = PostApiV1ExploreProjectsShelvesResponse;
export type ExploreProjectCard = ProjectPage["projects"][number];
export type ExploreProjectPreviewSize = ShelvesBody["previewSize"];
export type ExploreProjectInput =
  | { kind: "shelves"; previewSize: ExploreProjectPreviewSize }
  | Exclude<PageBody, { after: string }>;

export type InitialExploreProjects =
  | {
      kind: "shelves";
      previewSize: ExploreProjectPreviewSize;
      page: ProjectShelves | undefined;
      locale: Locale;
      updatedAt: number;
    }
  | {
      kind: "page";
      input: PageBody;
      page: ProjectPage | undefined;
      locale: Locale;
      updatedAt: number;
    };

function requestOptions({
  fetch,
  locale,
  signal,
}: {
  fetch: typeof globalThis.fetch;
  locale: Locale;
  signal: AbortSignal;
}) {
  const client = createPublicConversationPageClient(fetch);
  if (!client) throw new Error("Missing API origin");
  return {
    client,
    headers: apiLanguageHeaders(locale),
    signal,
    throwOnError: true,
  } satisfies {
    client: typeof client;
    headers: ReturnType<typeof apiLanguageHeaders>;
    signal: AbortSignal;
    throwOnError: true;
  };
}

export async function readExploreProjectShelves({
  previewSize,
  ...request
}: Parameters<typeof requestOptions>[0] & ShelvesBody) {
  const { data } = await postApiV1ExploreProjectsShelves({
    ...requestOptions(request),
    body: { previewSize },
  });
  return data;
}

export async function readExploreProjectPage({
  body,
  ...request
}: Parameters<typeof requestOptions>[0] & { body: PageBody }) {
  const { data } = await postApiV1ExploreProjectsPage({
    ...requestOptions(request),
    body,
  });
  return data;
}

const rootKey = "explore-projects";
const shelvesKey = [rootKey, "shelves"];
const pagesKey = [rootKey, "pages"];
const freshness = { staleTime: 15_000, refetchOnReconnect: "always" } as const;

export function exploreProjectShelvesOptions({
  locale,
  previewSize,
  initial,
}: {
  locale: Locale;
  previewSize: ExploreProjectPreviewSize;
  initial: InitialExploreProjects | undefined;
}) {
  const seed =
    initial?.kind === "shelves" &&
    initial.locale === locale &&
    initial.previewSize === previewSize
      ? initial
      : undefined;
  return queryOptions({
    queryKey: [...shelvesKey, locale, previewSize],
    queryFn: ({ signal }): Promise<ProjectShelves | null> =>
      readExploreProjectShelves({
        previewSize,
        locale,
        signal,
        fetch: globalThis.fetch,
      }),
    // Undefined leaves a client navigation cold. Null records an exhausted SSR
    // read so hydration shows Retry instead of starting another retry cycle.
    initialData: seed && (seed.page ?? null),
    initialDataUpdatedAt: seed?.updatedAt,
    ...freshness,
    refetchOnMount: seed ? seed.page !== undefined : "always",
    ...safeReadRetry,
  });
}

export function exploreProjectPagesOptions({
  locale,
  body,
  initial,
}: {
  locale: Locale;
  body: PageBody;
  initial: InitialExploreProjects | undefined;
}) {
  const seed =
    initial?.kind === "page" &&
    initial.locale === locale &&
    JSON.stringify(initial.input) === JSON.stringify(body)
      ? initial
      : undefined;
  return infiniteQueryOptions({
    queryKey: [...pagesKey, locale, body],
    initialPageParam: firstPage(),
    queryFn: ({ signal, pageParam }): Promise<ProjectPage | null> =>
      readExploreProjectPage({
        body:
          pageParam === undefined
            ? body
            : { kind: body.kind, after: pageParam },
        locale,
        signal,
        fetch: globalThis.fetch,
      }),
    getNextPageParam: (last) => last?.next,
    initialData: seed
      ? { pages: [seed.page ?? null], pageParams: [undefined] }
      : undefined,
    initialDataUpdatedAt: seed?.updatedAt,
    ...freshness,
    refetchOnMount: seed ? seed.page !== undefined : "always",
    ...safeReadRetry,
  });
}

function firstPage(): string | undefined {
  return undefined;
}

export async function refreshExploreProjects({
  cache,
  unlistedPublicSlug,
}: {
  cache: QueryClient;
  unlistedPublicSlug: string | undefined;
}) {
  const queries = { queryKey: [rootKey] };
  await cache.cancelQueries(queries);
  if (unlistedPublicSlug) {
    const omit = <T extends ProjectPage>(page: T): T => ({
      ...page,
      projects: page.projects.filter(
        ({ publicSlug }) => publicSlug !== unlistedPublicSlug,
      ),
    });
    cache.setQueriesData<ProjectShelves | null>(
      { queryKey: shelvesKey },
      (entry) =>
        entry && { active: omit(entry.active), newest: omit(entry.newest) },
    );
    cache.setQueriesData<InfiniteData<ProjectPage | null>>(
      { queryKey: pagesKey },
      (entry) =>
        entry && {
          ...entry,
          pages: entry.pages.map((page) => page && omit(page)),
        },
    );
  }
  await cache.invalidateQueries(queries);
}
