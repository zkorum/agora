<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import { onMount } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { boundedRead } from "#lib/api/create-api-client.js";
  import {
    postApiV1ParticipantHistoryList,
    postApiV1ParticipantHistoryResolve,
  } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ParticipantHistoryResolveData } from "#lib/api/generated/types.gen.js";
  import { readPrivatePage } from "#lib/api/private-page.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { exploreHref, historyHref } from "$logic/agora/participant-paths.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import type { ParticipationHistoryEntry } from "$state/agora/local-participation-history.js";
  import {
    nextHistoryExpiry,
    recentHistory,
  } from "$state/agora/local-participation-history.js";
  import { createProjectInvitationMatches } from "$state/agora/project-invitation-matches.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import DirectorySkeleton from "$ui/agora/directory-skeleton.svelte";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import CollectionToolbarSkeleton from "$ui/shared/collection-toolbar-skeleton.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Tabs from "$ui/shared/tabs.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import HistoryReading from "./history-reading.svelte";
  import ParticipantShareControl from "./participant-share-control.svelte";
  import ParticipationHistoryActivities from "./participation-history-activities.svelte";
  import { participationHistoryRows } from "./participation-history-rows.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const context = getWorkspaceProjects();
  const title = $derived(m.history_title());

  const history = $derived(context.participationHistory);
  const pageSize = 40;
  const session = getProjectManagementSession();
  const publicClient = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  type Destinations = PostApiV1ParticipantHistoryResolveData["body"]["visits"];
  const guest = $derived(
    history.entries.map((entry): Destinations[number] =>
      "conversationSlugId" in entry
        ? {
            kind: "activity",
            conversationSlugId: entry.conversationSlugId,
            visitedAt: entry.visitedAt,
          }
        : {
            kind: "project",
            projectAddress: entry.projectInvitationAddress,
            projectIdentity: entry.projectIdentity,
            visitedAt: entry.visitedAt,
          },
    ),
  );
  function firstCursor(): number | undefined {
    return undefined;
  }
  const remote = createInfiniteQuery(() => {
    const userId = session.userId;
    const viewer = context.participantSession.owner.userId;
    const language = displayLanguageCode(getLocale());
    const client = viewer ? session.client : publicClient;
    const destinations = userId ? [] : guest;

    async function fetchPage({
      pageParam,
      signal,
    }: {
      pageParam: number | undefined;
      signal: AbortSignal;
    }) {
      if (!client) throw new Error("Missing History client");
      return boundedRead({
        client,
        signal,
        read: async (options) => {
          if (userId) {
            const { data } = await postApiV1ParticipantHistoryList({
              ...options,
              body: { language, before: pageParam },
            });
            return data;
          }
          const start = pageParam ?? 0;
          const visits = destinations.slice(start, start + pageSize);
          const { data } = await postApiV1ParticipantHistoryResolve({
            ...options,
            body: { visits, language },
          });
          return {
            ...data,
            next:
              start + pageSize < destinations.length
                ? start + pageSize
                : undefined,
          };
        },
      });
    }

    return {
      ...safeReadRetry,
      enabled:
        !!client &&
        (!!userId ||
          (history.matchScope !== undefined && destinations.length > 0)),
      // An infinite refetch walks every loaded cursor. Reuse a fresh chain on
      // focus, reconnect and Back; invalidated visits still refresh immediately.
      staleTime: 30_000,
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
      queryKey: userId
        ? ["participant-history", userId, language]
        : ["guest-history", history.matchScope, viewer, language, destinations],
      gcTime: userId ? 300000 : 0,
      initialPageParam: firstCursor(),
      queryFn: async ({ pageParam, signal, client: cache, queryKey }) =>
        readPrivatePage({
          client: cache,
          queryKey,
          signal,
          read: () => fetchPage({ pageParam, signal }),
        }),
      getNextPageParam: (last) => last.next,
    };
  });
  let time = $state(Date.now());
  const visits = $derived(remote.data?.pages.flatMap((p) => p.visits) ?? []);
  const entries = $derived.by(() => {
    const now = Math.max(time, Date.now());
    const visible: ParticipationHistoryEntry[] = [];
    for (const v of visits) {
      const expired =
        v.invitationExpiresAt !== undefined && v.invitationExpiresAt <= now;
      if (v.kind === "project" && expired) continue;
      visible.push(
        v.kind === "activity"
          ? {
              conversationSlugId: v.conversationSlugId,
              kind: v.conversationType,
              method: v.method,
              status: v.closed ? "closed" : "open",
              projectTitle: v.projectTitle,
              publicProjectSlug: expired ? undefined : v.projectAddress,
              title: v.title,
              description: v.description,
              visitedAt: v.visitedAt,
              participated: v.participated,
            }
          : {
              projectInvitationAddress: v.projectAddress,
              title: v.title,
              conversationCount: v.conversationCount,
              description: v.description,
              organization: v.organization,
              visitedAt: v.visitedAt,
              participated: v.participated,
            },
      );
    }
    return recentHistory(visible, now);
  });
  function expire() {
    let deadline = nextHistoryExpiry(entries) ?? Infinity;
    for (const { invitationExpiresAt } of visits) {
      if (invitationExpiresAt !== undefined && invitationExpiresAt > time)
        deadline = Math.min(deadline, invitationExpiresAt);
    }
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(
      () => {
        time = Date.now();
      },
      Math.min(2147483647, Math.max(1, deadline - Date.now())),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }
  onMount(() => {
    const refresh = () => {
      time = Date.now();
      if (remote.isEnabled) void remote.refetch({ cancelRefetch: false });
    };
    const resume = (event: PageTransitionEvent) => {
      // Normal document loads already start a query. A restored document
      // must recheck access even inside the freshness window.
      if (event.persisted) refresh();
    };
    const checkExpiry = () => {
      if (document.visibilityState === "visible") time = Date.now();
    };
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("participant-history")
        : undefined;
    if (channel)
      channel.onmessage = () => {
        if (session.userId) refresh();
      };
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", checkExpiry);
      channel?.close();
    };
  });
  const tab = $derived(
    page.url.searchParams.get("tab") === "projects" ? "projects" : "activities",
  );
  // An explicit edit, including clearing the search, replaces the exact match.
  let query = $state<string>();
  let searchInput = $state<HTMLInputElement | null>(null);
  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }),
  );
  const layouts = {
    activities: createCollectionLayout("history-activities"),
    projects: createCollectionLayout("history-projects"),
  };
  const layout = $derived(layouts[tab]);
  const showRetry = $derived(showReadRetry(remote));
  const invitationMatches = createProjectInvitationMatches({
    history: () => history,
    active: () => tab === "activities",
  });
  const rows = $derived(
    participationHistoryRows({
      entries,
      invitationProjectHref: invitationMatches.projectHref,
    }),
  );
  const target = $derived.by(() => {
    if (query !== undefined) return;
    const saved = history.destinations.get(page.state.historyTarget);
    if (!saved) return;
    const exact = rows[tab].find((row) => row.href === saved.href);
    if (exact) return exact;
    // History may show a public project URL instead of the invitation URL.
    if (
      tab === "projects" &&
      saved.title &&
      rows.projects.some((row) => row.title === saved.title)
    )
      return { href: undefined, title: saved.title };
  });
  const more = $derived(!target && remote.hasNextPage);
  const tabs = $derived([
    {
      value: "activities",
      label: m.project_create_conversations(),
      count:
        formatAmount(rows.activities.length) + (remote.hasNextPage ? "+" : ""),
    },
    {
      value: "projects",
      label: m.app_nav_projects(),
      count:
        formatAmount(rows.projects.length) + (remote.hasNextPage ? "+" : ""),
    },
  ] as const);
  const filters = $derived([
    { value: "all", label: m.resources_filter_all() },
    { value: "visited", label: m.history_visited() },
    { value: "participated", label: m.history_participated() },
  ] as const);
  let filter = $state<(typeof filters)[number]["value"]>("all");
  let viewKey: string | undefined;
  let restoring = $state.raw<ReturnType<typeof history.previousView>>();
  snapshot({
    id: "participation-history-filters",
    capture: () => {
      const focused = document.activeElement;
      const main = searchInput?.closest("main");
      viewKey ??= crypto.randomUUID();
      history.rememberView({
        key: viewKey,
        view: {
          query,
          filter,
          pages: remote.data?.pages.length ?? 0,
          top: main?.scrollTop ?? 0,
          href:
            focused instanceof HTMLAnchorElement && main?.contains(focused)
              ? focused.href
              : undefined,
        },
      });
      return viewKey;
    },
    restore: (key: string) => {
      const value = history.previousView(key);
      if (!value) return;
      viewKey = key;
      query = value.query;
      filter = value.filter;
      restoring = value;
    },
  });
  function restorePosition(node: HTMLElement) {
    const view = restoring;
    if (!view || remote.isError || !remote.data) return;
    if (more && remote.data.pages.length < view.pages) {
      if (!remote.isFetching)
        void remote.fetchNextPage({ cancelRefetch: false });
      return;
    }
    const frame = requestAnimationFrame(() => {
      const main = node.closest("main");
      if (main) main.scrollTop = view.top;
      if (view.href)
        Array.from(node.querySelectorAll("a"))
          .find((a) => a.href === view.href)
          ?.focus({ preventScroll: true });
      restoring = undefined;
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  const needle = $derived(
    (query ?? "").trim().normalize().toLocaleLowerCase(getLocale()),
  );
  function matches(text: string) {
    return text.normalize().toLocaleLowerCase(getLocale()).includes(needle);
  }
  function participationMatches(participated: boolean) {
    return (
      filter === "all" || filter === (participated ? "participated" : "visited")
    );
  }
  // Sparse matches can be several pages apart. Fill the first page of
  // matches even if the first few results already push the sentinel offscreen.
  function fillMatches() {
    if (
      (!needle && filter === "all") ||
      remote.isFetching ||
      remote.isError ||
      !more ||
      (tab === "activities" ? activities.length : projects.length) >= pageSize
    )
      return;
    const timer = window.setTimeout(() => {
      void remote.fetchNextPage({ cancelRefetch: false });
    }, 150);
    return () => {
      window.clearTimeout(timer);
    };
  }
  const activities = $derived(
    rows.activities
      .filter(
        (row) =>
          (!target || row.href === target.href) &&
          participationMatches(row.participated) &&
          (matches(row.title) ||
            matches(row.projectTitle ?? "") ||
            matches(row.description ?? "")),
      )
      .sort((a, b) => b.visitedAt - a.visitedAt),
  );
  const projects = $derived(
    rows.projects
      .filter(
        (row) =>
          (!target ||
            (target.href
              ? row.href === target.href
              : row.title === target.title)) &&
          participationMatches(row.participated) &&
          (matches(row.title) ||
            matches(row.project.description) ||
            matches(row.project.organization)),
      )
      .sort((a, b) => b.visitedAt - a.visitedAt),
  );
  function selectTab(next: "activities" | "projects") {
    if (next === tab) return;
    void goto(historyHref(next), {
      replace: true,
      reset: false,
    });
  }
</script>

{#snippet projectReading(
  row: (typeof projects)[number],
  renderText: CollectionTextSnippet,
)}
  <HistoryReading
    address={{ projectAddress: row.projectAddress }}
    title={row.title}
    {renderText}
  />
{/snippet}

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    @container grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  <div {@attach expire}>
    <WorkspacePageHeading
      {title}
      onrefresh={remote.isEnabled
        ? () => remote.refetch({ cancelRefetch: false })
        : undefined}
    />
  </div>
  <p class="text-base text-ink-light">{m.history_intro()}</p>
  {#if (!session.userId && history.matchScope === undefined) || (remote.isFetching && !remote.data && !showRetry)}
    <div role="progressbar" aria-label={title} class="grid gap-6">
      <CollectionToolbarSkeleton />
      <div class="flex gap-4 border-b border-sky-lighter px-3 py-3.5">
        <Skeleton class="w-24" />
        <Skeleton class="w-20" />
      </div>
      <DirectorySkeleton
        view={tab === "projects" ? "compact-projects" : "activities"}
        layout={layout.value}
      />
    </div>
  {:else}
    <CollectionToolbar
      label={m.history_search()}
      bind:query={
        () => query ?? target?.title ?? "",
        (value: string) => {
          query = value;
        }
      }
      bind:searchRef={searchInput}
      bind:filter
      {filters}
      layout={layout.value}
      onlayoutchange={layout.set}
    />
    <Tabs
      value={tab}
      onValueChange={selectTab}
      {tabs}
      label={m.app_nav_history()}
      rootProps={{ dir: getTextDirection() }}
    >
      {#snippet panel(selected)}
        <div class="pt-6" {@attach fillMatches} {@attach restorePosition}>
          {#if !showRetry}
            <p role="status" class="sr-only">
              {selected === "activities"
                ? m.project_create_conversations()
                : m.app_nav_projects()}:
              {formatAmount(
                selected === "activities" ? activities.length : projects.length,
              )}
            </p>
          {/if}
          {#if selected === "activities" && activities.length}
            {#if invitationMatches.failed}
              <Button
                variant="quiet"
                size="control"
                loading={invitationMatches.fetching}
                onclick={invitationMatches.retry}>{m.auth_retry()}</Button
              >
            {/if}
            <ParticipationHistoryActivities
              rows={activities}
              layout={layout.value}
            />
          {:else if selected === "projects" && projects.length}
            {#snippet projectVisit(row: (typeof projects)[number])}
              <div
                class="flex w-full min-w-0 items-center justify-between gap-2"
              >
                <div class="grid min-w-0 gap-1 wrap-anywhere">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {#if layout.value === "grid"}
                      <span class="border-e border-sky-light pe-2"
                        >{m.project_workspace_activity_count({
                          count: formatAmount(row.project.conversationCount),
                        })}</span
                      >
                    {/if}
                    <span
                      >{row.participated
                        ? m.history_participated()
                        : m.history_visited()}</span
                    >
                  </div>
                  <span class="text-sm text-ink-light"
                    >{m.history_last_visited()}:
                    <time
                      class="whitespace-nowrap"
                      datetime={new Date(row.visitedAt).toISOString()}
                      >{date.format(row.visitedAt)}</time
                    >
                  </span>
                </div>
                <div class="relative z-1 shrink-0">
                  <ParticipantShareControl
                    compact
                    projectAddress={row.projectAddress}
                  />
                </div>
              </div>
            {/snippet}
            <ProjectCollection
              compact
              rows={projects}
              layout={layout.value}
              reading={projectReading}
              details={layout.value === "grid" ? projectVisit : undefined}
              creditLabel={m.project_create_credits()}
              listColumn={{
                label: m.history_participation(),
                content: projectVisit,
              }}
            >
              {#snippet organization(row: (typeof projects)[number])}
                <bdi>{row.project.organization}</bdi>
              {/snippet}
            </ProjectCollection>
          {:else if !more && !showRetry}
            <EmptyState
              title={selected === "activities"
                ? m.history_no_activities()
                : m.history_no_projects()}
              description={needle || filter !== "all"
                ? m.history_no_matches()
                : m.history_empty()}
            >
              {#snippet actions()}
                {#if needle || filter !== "all"}
                  <Button
                    variant="neutral"
                    size="control"
                    onclick={() => {
                      query = "";
                      filter = "all";
                      searchInput?.focus();
                    }}>{m.history_clear()}</Button
                  >
                {:else}
                  <Button variant="neutral" size="control" href={exploreHref()}
                    >{m.app_nav_explore()}</Button
                  >
                {/if}
              {/snippet}
            </EmptyState>
          {/if}
          {#if remote.isError}
            <p role="status" class="my-3 text-center text-ink-light">
              {m.history_load_error()}
            </p>
          {/if}
          <InfiniteScroll
            {more}
            busy={remote.isFetching}
            loadingMore={remote.isFetchingNextPage}
            failed={showRetry}
            loadMore={() => {
              if (
                target ||
                !remote.data ||
                (remote.isError && !remote.isFetchNextPageError)
              )
                void remote.refetch();
              else void remote.fetchNextPage();
            }}
          />
        </div>
      {/snippet}
    </Tabs>
  {/if}
</div>
