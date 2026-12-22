import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { organizationHandle as handleSchema } from "../../../../shared/src/types/organization-handles.js";
import { createPublicConversationPageClient } from "./conversation-page-query.js";
import { apiLanguageHeaders, boundedRead } from "./create-api-client.js";
import {
  postApiV1OrganizationDirectory,
  postApiV1OrganizationProfile,
} from "./generated/sdk.gen.js";
import type { PostApiV1OrganizationDirectoryResponse } from "./generated/types.gen.js";
import { checkOrganizationReadSignal } from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type OrganizationDirectoryRows =
  PostApiV1OrganizationDirectoryResponse["organizations"];

interface RequestPage {
  organizationHandle?: string;
  query: string;
  locale: Locale;
}
export async function readOrganizationPage({
  fetch,
  organizationHandle,
  query,
  locale,
  signal,
  after,
}: RequestPage & {
  fetch: typeof globalThis.fetch;
  signal: AbortSignal;
  after?: string;
}) {
  checkOrganizationReadSignal(signal);
  if (
    organizationHandle !== undefined &&
    !handleSchema.safeParse(organizationHandle).success
  )
    return { found: false as const };
  const client = createPublicConversationPageClient(fetch);
  if (!client) throw new Error("Missing API origin");
  const headers = apiLanguageHeaders(locale);
  try {
    if (organizationHandle !== undefined) {
      const { data } = await boundedRead({
        client,
        signal,
        read: (options) =>
          postApiV1OrganizationProfile({
            ...options,
            headers,
            body: { organizationHandle, query, after },
          }),
      });
      return data;
    }
    const { data } = await boundedRead({
      client,
      signal,
      read: (options) =>
        postApiV1OrganizationDirectory({
          ...options,
          headers,
          body: { query, after },
        }),
    });
    return data;
  } finally {
    checkOrganizationReadSignal(signal);
  }
}
type Result = Awaited<ReturnType<typeof readOrganizationPage>>;
const organizationPagesKey = "organization-pages";

export async function refreshOrganizationProjectListings({
  cache,
  unlistedPublicSlug,
}: {
  cache: QueryClient;
  unlistedPublicSlug: string | undefined;
}) {
  const queries = { queryKey: [organizationPagesKey] };
  await cache.cancelQueries(queries);
  if (unlistedPublicSlug) {
    cache.setQueriesData<InfiniteData<Result>>(
      queries,
      (entry) =>
        entry && {
          ...entry,
          pages: entry.pages.map((page) => {
            if (!("projects" in page)) return page;
            const projects = page.projects.filter(
              (project) => project.publicSlug !== unlistedPublicSlug,
            );
            // Other pages can be newer and already count the unlisting.
            if (projects.length === page.projects.length) return page;
            return {
              ...page,
              projects,
              profile: {
                ...page.profile,
                projectCount: Math.max(0, page.profile.projectCount - 1),
              },
            };
          }),
        },
    );
  }
  await cache.invalidateQueries(queries);
}

// A rename can move the same organization past a directory cursor.
export function organizationsFromPages(pages: readonly Result[] = []) {
  const rows = new Map<string, OrganizationDirectoryRows[number]>();
  for (const page of pages) {
    if ("organizations" in page)
      for (const org of page.organizations)
        rows.set(org.organizationSlugId, org);
  }
  return [...rows.values()];
}

export type OrganizationInitialPage = RequestPage & {
  page: Result | undefined;
  updatedAt: number;
};
export function organizationPages(
  request: RequestPage,
  initial?: OrganizationInitialPage,
) {
  const seed =
    initial &&
    initial.organizationHandle === request.organizationHandle &&
    initial.locale === request.locale &&
    initial.query === request.query
      ? initial
      : undefined;
  function firstPage(): string | undefined {
    return undefined;
  }
  return infiniteQueryOptions({
    queryKey: [
      organizationPagesKey,
      request.locale,
      request.organizationHandle ?? null,
      request.query,
    ],
    initialPageParam: firstPage(),
    queryFn: ({ signal, pageParam }) =>
      readOrganizationPage({
        ...request,
        fetch: globalThis.fetch,
        signal,
        after: pageParam,
      }),
    getNextPageParam: (last) => ("next" in last ? last.next : undefined),
    // No pages means SSR exhausted its retries. An empty directory still has
    // one successful page. Keep failures stale for reconnect, not hydration.
    initialData: seed
      ? seed.page
        ? { pages: [seed.page], pageParams: [undefined] }
        : { pages: [], pageParams: [] }
      : undefined,
    initialDataUpdatedAt: seed?.page ? seed.updatedAt : 0,
    refetchOnMount: !seed || !!seed.page,
    staleTime: 15_000,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
