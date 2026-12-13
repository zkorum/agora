import { InfiniteQueryObserver, QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createApiClient } from "./create-api-client.js";
import { projectManagementOverviewOptions } from "./project-management-overview.js";
import {
  type ManagedProject,
  projectManagementQueryKey,
  projectManagementQueryOptions,
} from "./project-management-query.js";

it("a denied continuation clears the project's cards and sidebar title even if another locale replies late", async () => {
  const cache = new QueryClient();
  const projectManagementSlugId = "tR4eeOTjts8T-Yin-MockQ";
  const userId = "facilitator";
  const project = {
    projectManagementSlugId,
    title: "Budget consultation",
    directoryVisibility: "unlisted",
    managingOrganizationNames: [],
    access: "managing",
    managementOrganizationSlugIds: ["test-organization-slug"],
    conversationCount: 2,
  };
  const other = {
    ...project,
    projectManagementSlugId: "rZf4Wsd_NyrS2b6omL-QTw",
    title: "Parks",
  };
  const draft = {
    status: "draft",
    draftSlugId: "shared_draft_reference",
    conversationType: "polis",
    title: "Budget draft",
  };
  const overview = {
    title: project.title,
    draftCount: 1,
    publishedCount: 1,
    conversations: [draft],
    nextCursor: { revision: 0, position: 0 },
  };
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(overview))
      .mockResolvedValueOnce(Response.json(overview))
      .mockResolvedValueOnce(Response.json(overview))
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(null, { status: 503, headers: { "Retry-After": "30" } }),
      ),
  });
  const options = (locale: Locale) =>
    projectManagementOverviewOptions({
      client,
      getUserId: () => userId,
      onSessionError: vi.fn(),
      projectManagementSlugId,
      locale,
    });
  let unsubscribe: (() => void) | undefined;
  try {
    const english = options("en");
    const french = options("fr");
    const listKey = [...projectManagementQueryKey(userId), "en"];
    cache.setQueryData(listKey, { projects: [project, other] });
    await cache.infiniteQuery(english);
    await cache.infiniteQuery(french);
    const german = options("de");
    await cache.infiniteQuery(german);
    const open = new InfiniteQueryObserver(cache, german);
    unsubscribe = open.subscribe(vi.fn());
    const refreshing = Promise.allSettled([
      cache.infiniteQuery({ ...french, staleTime: 0 }),
    ]);
    await started.promise;
    const continuation = await new InfiniteQueryObserver(
      cache,
      english,
    ).fetchNextPage();
    expect(continuation.isError).toBe(true);
    late.resolve(Response.json(overview));
    await refreshing;
    expect(cache.getQueryData(english.queryKey)?.pages).toEqual([]);
    expect(cache.getQueryData(french.queryKey)).toBeUndefined();
    expect(open.getCurrentResult().data).toBeUndefined();
    expect(cache.getQueryData(listKey)).toEqual({ projects: [other] });
  } finally {
    unsubscribe?.();
    cache.clear();
  }
});

it.each([200, 401, 403])(
  "a Projects response of %i clears inaccessible overviews before a later outage",
  async (status) => {
    const cache = new QueryClient();
    const userId = "facilitator";
    const removed = "tR4eeOTjts8T-Yin-MockQ";
    const retained = "rZf4Wsd_NyrS2b6omL-QTw";
    const project: ManagedProject = {
      projectManagementSlugId: removed,
      title: "Budget consultation",
      directoryVisibility: "unlisted",
      managingOrganizationNames: [],
      access: "managing",
      managementOrganizationSlugIds: ["test-organization-slug"],
      conversationCount: 1,
    };
    const otherProject = {
      ...project,
      projectManagementSlugId: retained,
      title: "Parks",
    };
    const draft = {
      status: "draft",
      draftSlugId: "shared_draft_reference",
      conversationType: "polis",
      title: "Budget draft",
    };
    const overview = {
      title: project.title,
      draftCount: 1,
      publishedCount: 0,
      conversations: [draft],
      nextCursor: { revision: 0, position: 0 },
    };
    const started = Promise.withResolvers<undefined>();
    const late = Promise.withResolvers<Response>();
    const outage = () =>
      new Response(null, { status: 503, headers: { "Retry-After": "30" } });
    let phase: "warm" | "list-outage" | "revoked" = "warm";
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.url.endsWith("/project/management/list")) {
          if (phase !== "revoked") return outage();
          return status === 200
            ? Response.json({ projects: [otherProject] })
            : new Response(null, { status });
        }
        if (phase === "list-outage") {
          started.resolve(undefined);
          return late.promise;
        }
        if (phase === "revoked") return outage();
        const body = await request.text();
        return Response.json({
          ...overview,
          title: body.includes(retained) ? otherProject.title : overview.title,
          nextCursor: body.includes('"before"')
            ? undefined
            : overview.nextCursor,
        });
      },
    });
    const options = (
      locale: Locale,
      projectManagementSlugId = removed,
      owner = userId,
    ) =>
      projectManagementOverviewOptions({
        client,
        getUserId: () => owner,
        onSessionError: vi.fn(),
        projectManagementSlugId,
        locale,
      });
    const list = (locale: Locale) =>
      projectManagementQueryOptions({
        client,
        locale,
        userId,
        isCurrentOwner: () => true,
        onError: vi.fn(),
      });
    const english = options("en");
    const french = options("fr");
    const other = options("en", retained);
    const otherAccount = options("en", removed, "other-account");
    const frenchOverview = new InfiniteQueryObserver(cache, french);
    let unsubscribe: (() => void) | undefined;

    try {
      cache.setQueryData(list("en").queryKey, () => ({
        projects: [project, otherProject],
      }));
      cache.setQueryData(list("de").queryKey, () => ({ projects: [project] }));
      await cache.infiniteQuery(english);
      await new InfiniteQueryObserver(cache, english).fetchNextPage();
      await cache.infiniteQuery(french);
      await cache.infiniteQuery(other);
      await cache.infiniteQuery(otherAccount);
      unsubscribe = frenchOverview.subscribe(vi.fn());
      phase = "list-outage";
      const refreshing = frenchOverview.refetch();
      await started.promise;

      const listOptions = list("fr");
      await expect(cache.query(listOptions)).rejects.toMatchObject({
        failure: { status: 503 },
      });
      expect(cache.getQueryData(english.queryKey)?.pages).toHaveLength(2);

      phase = "revoked";
      await cache.query(listOptions);
      late.resolve(Response.json(overview));
      await refreshing;

      await expect(cache.infiniteQuery(english)).rejects.toMatchObject({
        failure: { status: 503 },
      });
      expect(cache.getQueryData(english.queryKey)).toBeUndefined();
      expect(frenchOverview.getCurrentResult().data).toBeUndefined();
      expect(cache.getQueryData(other.queryKey)?.pages[0]?.title).toBe(
        status === 200 ? "Parks" : undefined,
      );
      expect(cache.getQueryData(otherAccount.queryKey)?.pages[0]?.title).toBe(
        project.title,
      );
      expect(cache.getQueryData(list("en").queryKey)).toEqual(
        status === 200 ? { projects: [otherProject] } : undefined,
      );
      expect(cache.getQueryData(list("de").queryKey)).toBeUndefined();
    } finally {
      unsubscribe?.();
      cache.clear();
    }
  },
);
