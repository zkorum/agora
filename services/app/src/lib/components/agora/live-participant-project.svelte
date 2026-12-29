<script lang="ts">
  import {
    createInfiniteQuery,
    createQuery,
    type Query,
    type QueryFilters,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { type Snippet, tick, untrack } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { createLiveRead } from "#lib/api/live-read.js";
  import { projectDocumentsConfigured } from "#lib/api/participant-project-documents.js";
  import { participantProjectNavigationOptions } from "#lib/api/participant-project-navigation.js";
  import {
    applyProjectStats,
    type InitialParticipantProject,
    participantProjectPageOptions,
  } from "#lib/api/participant-project-page.js";
  import type { ReadingText } from "#lib/api/participant-translation.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { snapshot } from "$app/navigation";
  import { navigating } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { createGuestVisitRecorder } from "$state/agora/participation-history.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ParticipantPageHeading from "$ui/agora/participant-page-heading.svelte";
  import ProjectPageSkeleton from "$ui/agora/project-page-skeleton.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import RoleViewLink from "$ui/agora/role-view-link.svelte";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Metrics from "$ui/shared/metrics.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import type { SSEEventDataByType } from "../../../../../shared/src/types/sse.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import AccountVisit from "./account-visit.svelte";
  import { getLiveRefresh } from "./live-refresh.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import ParticipantProjectConversation from "./participant-project-conversation.svelte";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import ParticipantProjectDocuments from "./participant-project-documents.svelte";
  import ParticipantShareControl from "./participant-share-control.svelte";
  import ParticipantTranslation from "./participant-translation.svelte";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectReadState from "./project-read-state.svelte";
  import { notifyProjectShareChanged } from "./project-share-notice.js";
  import SubscriptionBell from "./subscription-bell.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    projectAddress: routeProjectAddress,
    locale,
    initial,
  }: {
    projectAddress: string;
    locale: Locale;
    initial: InitialParticipantProject;
  } = $props();
  // The route keys this visit by locale and address, even during teardown.
  const projectAddress = untrack(() => routeProjectAddress);
  const client = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const observeTitle = getWorkspaceTitleObserver();
  const cache = useQueryClient();
  const liveRefresh = getLiveRefresh();
  const session = getProjectManagementSession();
  const projectManagement = getProjectManagementList();
  const context = getWorkspaceProjects();
  const userId = $derived(context.participantSession.owner.userId);
  let input = $state("");
  let submittedSearch = $state("");
  function resetSearch() {
    input = "";
    submittedSearch = "";
  }
  function trackSearchReader() {
    if (userId) return resetSearch;
  }
  $effect.pre(trackSearchReader);

  // Kit persists snapshots. Keep search terms in the reader's in-memory cache.
  const searchKey = (id: string) => ["participant-project-search", userId, id];
  snapshot({
    id: "participant-project-search",
    capture: () => {
      if (!input && !submittedSearch) return;
      const id = crypto.randomUUID();
      cache.setQueryData(searchKey(id), { input, search: submittedSearch });
      return id;
    },
    restore: (id) => {
      const saved = id
        ? cache.getQueryData<{ input: string; search: string }>(searchKey(id))
        : undefined;
      input = saved?.input ?? "";
      submittedSearch = saved?.search ?? "";
    },
    reset: resetSearch,
  });

  const publicOverview = $derived(
    participantProjectPageOptions({
      client,
      projectAddress,
      locale,
      search: "",
    }),
  );
  const overview = createInfiniteQuery(() => ({
    ...(userId
      ? participantProjectPageOptions({
          client: session.client,
          projectAddress,
          locale,
          search: "",
          userId,
        })
      : publicOverview),
    enabled: browser,
    initialData:
      userId || initial.kind === "client-navigation"
        ? undefined
        : {
            pages: [
              initial.kind === "loaded"
                ? initial.page
                : { kind: "initial-failure" as const },
            ],
            pageParams: [undefined],
          },
    initialDataUpdatedAt: initial.kind === "loaded" ? initial.updatedAt : 0,
    // A failed SSR read is stale on reconnect/focus, but hydration must not repeat it.
    refetchOnMount: (query) =>
      query.state.data?.pages[0]?.kind !== "initial-failure",
  }));
  const publicFallback = $derived.by(() => {
    if (
      !userId ||
      overview.data ||
      !(overview.isPending || isTransientReadFailure(overview.error))
    )
      return;
    const first = cache.getQueryData(publicOverview.queryKey)?.pages[0];
    if (first?.kind === "overview") return first;
  });
  const page = $derived(overview.data?.pages[0] ?? publicFallback);
  const unavailable = $derived(page?.kind === "unavailable");
  const project = $derived(
    page?.kind === "overview" ? page.data.project : undefined,
  );
  const publicSlug = $derived(project?.publicSlug);
  const shareAddress = $derived(
    publicSlug ??
      (project?.projectSlugId
        ? projectInvitationAddress(project.projectSlugId)
        : projectAddress),
  );
  const shareKey = $derived(
    project && `${project.sourceVersion}:${shareAddress}`,
  );
  let shareControl = $state.raw<{
    isOpen(): boolean;
    isFocused(): boolean;
    focus(): void;
  }>();
  async function handleShareReplacement() {
    const previous = navigating.to ? undefined : shareControl;
    if (!previous) return;
    const wasOpen = previous.isOpen();
    if (!wasOpen && !previous.isFocused()) return;
    await tick();
    if (navigating.to || !shareControl || shareControl === previous) return;
    if (document.activeElement === document.body) shareControl.focus();
    if (wasOpen) notifyProjectShareChanged();
  }
  function watchShareTarget() {
    if (shareKey) void untrack(handleShareReplacement);
  }
  $effect.pre(watchShareTarget);

  const documentCount = $derived(
    projectDocumentsConfigured ? project?.documentCount : undefined,
  );
  const managedProject = $derived.by(() => {
    const sourceVersion = project?.sourceVersion;
    if (
      session.identityStatus !== "ready" ||
      !session.userId ||
      publicFallback ||
      sourceVersion === undefined
    )
      return undefined;
    return projectManagement.projects?.find(
      (row) => row.sourceVersion === sourceVersion,
    );
  });
  const search = $derived(publicFallback ? "" : submittedSearch);
  const searchResults = createInfiniteQuery(() => ({
    ...participantProjectPageOptions({
      client: userId ? session.client : client,
      userId,
      projectAddress,
      expectedIdentity: project?.sourceVersion,
      locale,
      search,
    }),
    enabled: browser && !!search && !!project,
  }));
  const selected = $derived(search ? searchResults : overview);
  const showSelectedRetry = $derived(showReadRetry(selected));
  async function loadNextPage() {
    const activeQuery = selected;
    const requestedSearch = search;
    const reader = userId;
    const identity = project?.sourceVersion;
    const result = await activeQuery.fetchNextPage();
    if (
      hasHttpStatus(result.error, 409) &&
      requestedSearch === search &&
      reader === userId &&
      identity === project?.sourceVersion &&
      projectAddress === routeProjectAddress
    )
      await activeQuery.refetch();
  }
  // Without a search, the activities list already owns the retry for a
  // failed refresh or continuation once the project has loaded.
  const showOverviewRetry = $derived(
    page?.kind === "initial-failure" ||
      ((!project || !!search) && showReadRetry(overview)),
  );
  const projectIdentity = $derived(
    publicProjectSlugSchema.safeParse(projectAddress).success
      ? project?.sourceVersion
      : undefined,
  );
  const recordGuestVisit = createGuestVisitRecorder(
    () => context.participationHistory,
  );
  function trackInvitation(
    overviewProject: NonNullable<typeof project> | undefined,
  ) {
    return () => {
      const address = projectAddress;
      if (publicFallback) return;
      recordGuestVisit((history) => {
        if (overviewProject) {
          history.recordProjectInvitation({
            projectInvitationAddress: address,
            projectIdentity,
            title: overviewProject.title,
            conversationCount: overviewProject.conversationCount,
          });
        } else {
          history.denyProjectInvitation(address);
        }
      });
    };
  }
  const selectedPages = $derived(
    selected.data?.pages ?? (publicFallback ? [publicFallback] : undefined),
  );
  const cards = $derived.by(() => {
    const rows =
      selectedPages?.flatMap((result) =>
        "data" in result ? result.data.conversations : [],
      ) ?? [];
    return [...new Map(rows.map((row) => [row.contentVersion, row])).values()];
  });
  const liveVersion = $derived(
    publicFallback || project?.directoryVisibility === "unlisted"
      ? undefined
      : project?.sourceVersion,
  );
  function observeProject() {
    const sourceVersion = liveVersion;
    if (!liveRefresh || !sourceVersion) return;
    const reader = userId;
    let disposed = false;
    const current = () =>
      !disposed && reader === userId && sourceVersion === liveVersion;
    const filters = {
      queryKey: ["participant-project-page", projectAddress, reader, locale],
    };
    const documentFilters: QueryFilters = {
      type: "active",
      queryKey: [
        "participant-project-documents",
        projectAddress,
        sourceVersion,
        reader,
        locale,
      ],
    };
    async function refresh(scope: QueryFilters) {
      if (!current()) return;
      if (cache.isFetching(scope)) {
        await cache.refetchQueries(
          { ...scope, type: "active", fetchStatus: "fetching" },
          { cancelRefetch: false },
        );
      }
      if (current())
        await cache.invalidateQueries(scope, { cancelRefetch: false });
    }
    const reads = createLiveRead(() =>
      Promise.all([refresh(filters), refresh(documentFilters)]),
    );
    const queries = cache.getQueryCache();
    const pending = new WeakMap<
      object,
      { query: Query; stats: SSEEventDataByType["project_stats_updated"] }
    >();
    const stopWatching = queries.subscribe(({ type, query }) => {
      if (type !== "updated" || query.state.fetchStatus !== "idle") return;
      const update = pending.get(query);
      if (!update) return;
      pending.delete(query);
      if (current()) applyProjectStats({ cache, ...update });
    });
    let mismatchedCount: number | undefined;
    const unsubscribe = liveRefresh.subscribeProject({
      sourceVersion,
      onRefresh() {
        reads.wake();
      },
      onStats(stats) {
        if (!current() || stats.sourceVersion !== sourceVersion) return;
        if (stats.conversationCount === project?.conversationCount) {
          mismatchedCount = undefined;
        } else if (stats.conversationCount !== mismatchedCount) {
          mismatchedCount = stats.conversationCount;
          reads.wake();
        }
        for (const query of queries.findAll(filters)) {
          if (query.state.fetchStatus !== "idle") {
            const previous = pending.get(query)?.stats;
            const cards = [...(previous?.cards ?? []), ...stats.cards];
            pending.set(query, {
              query,
              stats: {
                ...stats,
                cards: [
                  ...new Map(
                    cards.map((card) => [card.contentVersion, card]),
                  ).values(),
                ],
              },
            });
          }
          applyProjectStats({ cache, query, stats });
        }
      },
    });
    return () => {
      disposed = true;
      reads.dispose();
      stopWatching();
      unsubscribe();
    };
  }
  $effect(observeProject);
  const history = $derived(context.participationHistory);
  const knownActivities = $derived(
    history.matchScope === undefined
      ? []
      : history.entries
          .flatMap((entry) =>
            "conversationSlugId" in entry ? [entry.conversationSlugId] : [],
          )
          .sort(),
  );
  const navigation = createQuery(() =>
    participantProjectNavigationOptions({
      client: userId ? session.client : client,
      userId,
      guestScope: history.matchScope,
      projectAddress,
      expectedIdentity:
        !publicFallback && cards.some((card) => !card.conversationSlugId)
          ? project?.sourceVersion
          : undefined,
      conversationSlugIds: knownActivities,
    }),
  );
  const dateFormat = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
  );
</script>

<svelte:head>
  {#if project && !unavailable}<title>{project.title} · Agora</title>{/if}
</svelte:head>

<div
  class="
    grid grid-cols-1 content-start gap-6 p-4
    sm:p-6
    lg:p-10
  "
  {@attach unavailable ? trackInvitation(undefined) : undefined}
>
  <ProjectReadState
    view="participant"
    missing={unavailable}
    ready={!!project}
    failed={showOverviewRetry}
    loading={overview.isFetching}
    retry={() => void overview.refetch()}
  />
  {#if project}
    {@const participations = formatExactAmount(project.participationCount)}
    {@const votes = formatExactAmount(project.voteCount)}
    <header
      class="grid min-w-0 grid-cols-1 gap-2"
      {@attach trackInvitation(project)}
    >
      {#key projectIdentity ?? projectAddress}
        {#if !publicFallback}<AccountVisit
            target={{ kind: "project", projectAddress, projectIdentity }}
          />{/if}
      {/key}
      <ParticipantTranslation
        text={project}
        translation={publicFallback ? undefined : project.translation}
        subject={{ kind: "project", projectAddress }}
        {locale}
        readScope={JSON.stringify([
          "participant-project",
          projectAddress,
          project.sourceVersion,
          "",
        ])}
        refresh={() => overview.refetch({ cancelRefetch: false })}
      >
        {#snippet children(text: ReadingText, control: Snippet)}
          <ParticipantPageHeading
            title={text.title}
            coverImageSrc={project?.bannerImageUrl}
            bannerGradient={project?.bannerGradient}
            titleRegionAttachment={observeTitle({ title: text.title })}
          >
            {#snippet titleAction()}
              {#if managedProject}
                <RoleViewLink
                  href={managementProjectSlugHref(managedProject.projectSlugId)}
                  view={managedProject.access === "managing"
                    ? "manager"
                    : "moderator"}
                />
              {/if}
              <div
                class="
                  ms-auto flex max-w-full flex-wrap items-center justify-end
                  gap-1
                "
              >
                <RefreshButton
                  disabled={selected.isFetchingNextPage}
                  onrefresh={() =>
                    Promise.all([
                      overview.refetch({ cancelRefetch: false }),
                      navigation.isEnabled &&
                        navigation.refetch({ cancelRefetch: false }),
                      searchResults.isEnabled &&
                        searchResults.refetch({ cancelRefetch: false }),
                    ])}
                />
                {#key projectAddress}
                  <div class="flex items-center gap-1">
                    <SubscriptionBell
                      target={{ kind: "project", projectAddress }}
                      title={text.title}
                    />
                    {#if project && !publicFallback}
                      <AbuseMenu
                        target={{
                          kind: "project",
                          projectAddress,
                          sourceVersion: project.sourceVersion,
                          field: "other",
                        }}
                        displayedText={[
                          text.title,
                          text.subtitle,
                          text.bodyHtml,
                        ].join("\n")}
                      />
                    {/if}
                  </div>
                {/key}
              </div>
            {/snippet}
          </ParticipantPageHeading>
          {#if text.subtitle}
            <p dir="auto" class="wrap-anywhere text-ink-dark">{text.subtitle}</p
            >
          {/if}
          {#if text.bodyHtml}
            <div dir="auto" class="text-ink-light">
              <ExpandableText lines={3}>
                <RichTextDisplay html={text.bodyHtml} />
              </ExpandableText>
            </div>
          {/if}
          {@render control()}
        {/snippet}
      </ParticipantTranslation>
      <div
        class="
          @container/credits mt-2 flex min-w-0 flex-col items-start gap-x-5
          gap-y-3
          sm:flex-row sm:flex-wrap sm:items-center sm:justify-between
        "
      >
        {#if project.attributions.length || (documentCount ?? 0) > 0}
          <div
            class="
              flex max-w-full min-w-0 flex-col items-start gap-2
              sm:flex-row sm:flex-wrap sm:items-center
            "
          >
            <ParticipantProjectCredits
              attributions={project.attributions}
              contact={project.contact}
              source="public-header"
              reportProject={publicFallback
                ? undefined
                : { projectAddress, sourceVersion: project.sourceVersion }}
            />
            {#if documentCount !== undefined && documentCount > 0}
              {#key project.sourceVersion}
                <ParticipantProjectDocuments
                  {documentCount}
                  {projectAddress}
                  expectedIdentity={project.sourceVersion}
                  {locale}
                  userId={session.userId}
                  publicClient={client}
                />
              {/key}
            {/if}
          </div>
        {/if}
        <div
          class="
            ms-auto flex w-full max-w-full min-w-0 flex-wrap items-center
            gap-x-5 gap-y-2
            sm:w-auto
          "
        >
          <Metrics
            variant="inline"
            scope={projectAddress}
            items={[
              {
                icon: "participants",
                value: project.participationCount,
                exact: true,
                label: m.participant_project_participations({
                  count: participations,
                }),
              },
              {
                icon: "vote",
                value: project.voteCount,
                exact: true,
                label: m.participant_project_votes({ count: votes }),
              },
            ]}
          />
          {#if !publicFallback}
            {#key shareKey}
              <div class="ms-auto flex max-w-full">
                <ParticipantShareControl
                  bind:this={shareControl}
                  projectAddress={shareAddress}
                />
              </div>
            {/key}
          {/if}
        </div>
      </div>
    </header>

    <section
      class="@container grid grid-cols-1 gap-3"
      aria-labelledby="participant-activities"
      aria-busy={selected.isFetching}
    >
      <div
        class="
          flex flex-wrap items-center justify-between gap-2
          @max-[15rem]:[&>form]:flex-wrap @max-[15rem]:[&>form]:justify-end
        "
      >
        <h2
          id="participant-activities"
          class="flex items-center gap-2 text-lg font-semibold wrap-anywhere"
        >
          {m.project_create_conversations()}
          <span
            class="
              rounded-sm bg-sky-lighter px-1 text-xs font-normal text-ink-light
            "
          >
            <AnimatedAmount
              amount={project.conversationCount}
              scope={projectAddress}
            />
          </span>
        </h2>
        {#if project.conversationCount > 0 || submittedSearch}
          <SearchForm
            label={m.participant_project_search()}
            disabled={!!publicFallback}
            bind:value={input}
            onsubmit={() => {
              submittedSearch = input.trim();
            }}
            maxlength={200}
          />
        {/if}
      </div>
      {#if navigation.isEnabled && showReadRetry(navigation)}
        <ReadRetry
          message={m.project_load_error()}
          loading={navigation.isFetching}
          retry={() => void navigation.refetch()}
        />
      {/if}
      {#each cards as card (card.contentVersion)}
        {@const method = card.method}
        {@const conversationSlugId =
          card.conversationSlugId ?? navigation.data?.get(card.contentVersion)}
        {@const directMethod = method === "polis" || method === "gathering"}
        <ParticipantTranslation
          text={card}
          translation={publicFallback ? undefined : card.translation}
          subject={conversationSlugId
            ? {
                kind: "conversation",
                conversationSlugId,
                publicSlug,
              }
            : undefined}
          {locale}
          readScope={JSON.stringify([
            "participant-project",
            projectAddress,
            project.sourceVersion,
            search,
          ])}
          refresh={() => selected.refetch({ cancelRefetch: false })}
        >
          {#snippet children(text: ReadingText, control: Snippet)}
            <ParticipantProjectConversation
              title={text.title}
              description={text.bodyPlainText ?? ""}
              translationControl={control}
              kind={directMethod ? method : "prioritizing"}
              method={directMethod ? undefined : method}
              status={card.isClosed ? "closed" : "open"}
              createdAt={card.createdAt}
              {dateFormat}
              href={conversationSlugId
                ? participantConversationHref({
                    conversationSlugId,
                    publicSlug,
                  })
                : undefined}
              stats={card.isIndexed ? card.stats : undefined}
              {publicSlug}
              shareConversationSlugId={publicFallback
                ? undefined
                : conversationSlugId}
            >
              {#snippet actions()}
                <AbuseMenu
                  target={{
                    kind: "projectConversation",
                    projectAddress,
                    sourceVersion: card.contentVersion,
                  }}
                  displayedText={[text.title, text.bodyPlainText].join("\n")}
                />
              {/snippet}
            </ParticipantProjectConversation>
          {/snippet}
        </ParticipantTranslation>
      {/each}
      {#if !selectedPages && selected.isPending && !showSelectedRetry && !showOverviewRetry}
        <ProjectPageSkeleton view="activities" />
      {:else if selectedPages && !cards.length && !selected.isError}
        <p class="text-ink-light" role="status">
          {search
            ? m.participant_project_search_empty()
            : m.participant_project_empty()}
        </p>
      {/if}
      {#if showSelectedRetry}
        <p class="text-ink-light" role="alert">{m.project_load_error()}</p>
      {/if}
      <InfiniteScroll
        more={selected.hasNextPage}
        busy={!browser || selected.isFetching}
        loadingMore={selected.isFetchingNextPage}
        failed={showSelectedRetry}
        auto={!navigating.to && !publicFallback}
        loadMore={() => {
          if (
            showSelectedRetry &&
            !(
              selected.isFetchNextPageError &&
              isTransientReadFailure(selected.error)
            )
          )
            void selected.refetch();
          else void loadNextPage();
        }}
      />
    </section>
  {/if}
</div>
