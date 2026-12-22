import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createPublicConversationPageClient } from "./conversation-page-query.js";
import { apiLanguageHeaders, boundedRead } from "./create-api-client.js";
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
type ExploreProjectPreviewSize = ShelvesBody["previewSize"];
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

interface ExploreRequest {
  fetch?: typeof globalThis.fetch;
  locale: Locale;
  signal: AbortSignal;
}

function projectReadOptions({
  fetch = globalThis.fetch,
  signal,
}: Pick<ExploreRequest, "fetch" | "signal">) {
  const client = createPublicConversationPageClient(fetch);
  if (!client) throw new Error("Missing API origin");
  return { client, signal };
}

export async function readExploreProjectShelves({
  previewSize,
  locale,
  ...request
}: ExploreRequest & ShelvesBody) {
  const { data } = await boundedRead({
    ...projectReadOptions(request),
    read: (options) =>
      postApiV1ExploreProjectsShelves({
        ...options,
        headers: apiLanguageHeaders(locale),
        body: { previewSize },
      }),
  });
  return data;
}

export async function readExploreProjectPage({
  body,
  locale,
  ...request
}: ExploreRequest & { body: PageBody }) {
  const { data } = await boundedRead({
    ...projectReadOptions(request),
    read: (options) =>
      postApiV1ExploreProjectsPage({
        ...options,
        headers: apiLanguageHeaders(locale),
        body,
      }),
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
    (initial.previewSize === previewSize || initial.page === undefined)
      ? initial
      : undefined;
  return queryOptions({
    queryKey: [...shelvesKey, locale, previewSize],
    queryFn: ({ signal }): Promise<ProjectShelves | null> =>
      readExploreProjectShelves({
        previewSize,
        locale,
        signal,
      }),
    initialData: seed && (seed.page ?? null),
    initialDataUpdatedAt: seed?.page ? seed.updatedAt : 0,
    ...freshness,
    refetchOnMount: !seed || seed.page !== undefined,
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
      }),
    getNextPageParam: (last) => last?.next,
    initialData: seed
      ? { pages: [seed.page ?? null], pageParams: [undefined] }
      : undefined,
    initialDataUpdatedAt: seed?.page ? seed.updatedAt : 0,
    ...freshness,
    refetchOnMount: !seed || seed.page !== undefined,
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
