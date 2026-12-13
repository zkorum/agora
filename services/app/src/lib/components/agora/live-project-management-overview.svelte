<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onMount, type Snippet, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    comparisonDraftQuery,
    duplicateComparisonDraft,
  } from "#lib/api/comparison-draft.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import {
    duplicateGatheringDraft,
    gatheringDraftQuery,
  } from "#lib/api/gathering-draft.js";
  import {
    duplicateMappingDraft,
    type DuplicateMappingDraftSource,
    mappingDraftQuery,
  } from "#lib/api/mapping-draft.js";
  import {
    isProjectManagementUnavailable,
    projectManagementOverviewOptions,
  } from "#lib/api/project-management-overview.js";
  import { duplicateQvDraft, qvDraftQuery } from "#lib/api/qv-draft.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import CreateActivityDraft from "./create-activity-draft.svelte";
  import EmailUpdateLink from "./email-update-link.svelte";
  import { createLinkedConversationCatalog } from "./linked-conversation-catalog.svelte.js";
  import LiveProjectConversationOrder from "./live-project-conversation-order.svelte";
  import LiveProjectSettings from "./live-project-settings.svelte";
  import LiveProjectShare from "./live-project-share.svelte";
  import {
    managementConversationHref,
    managementDraftHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import ModerationCount from "./moderation-count.svelte";
  import {
    isSameTabClick,
    previousScreenState,
  } from "./organization-navigation.js";
  import ParticipantTranslation from "./participant-translation.svelte";
  import ProjectConversationActions from "./project-conversation-actions.svelte";
  import { projectConversationCredit } from "./project-conversation-navigation.js";
  import { projectConversationPosition } from "./project-conversation-order-presentation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    projectSettingsHash,
    type ProjectSettingsTarget,
  } from "./project-settings-target.js";
  import { getDeletionDialog } from "./workspace-deletion-context.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectManagementSlugId,
    settingsOpen,
  }: { projectManagementSlugId: string; settingsOpen: boolean } = $props();
  const session = getProjectManagementSession();
  const deletion = getDeletionDialog();
  const cache = useQueryClient();
  const linkedSources = createLinkedConversationCatalog(
    () => projectManagementSlugId,
  );
  const catalog = $derived(linkedSources.sources);
  const linkedSourceById = $derived(
    new Map(catalog?.map((source) => [source.id, source])),
  );
  interface DuplicateBookmark {
    draftSlugId: string;
    method: "polis" | "gathering" | "qv" | "comparisons";
  }
  let duplicateState = $state.raw<
    {
      key: string;
      status: "creating" | "checking" | "uncertain" | "missing" | "failed";
    } & DuplicateBookmark
  >();
  const duplicateKey = $derived(
    session.userId
      ? `agora.pending-mapping-duplicate:${session.userId}:${projectManagementSlugId}`
      : undefined,
  );
  const currentDuplicate = $derived(
    duplicateState?.key === duplicateKey ? duplicateState : undefined,
  );
  let mounted = $state(false);
  let visit = 0;
  const restoredDuplicate = $derived(
    mounted && duplicateKey && !currentDuplicate
      ? pendingDuplicate(duplicateKey)
      : undefined,
  );
  onMount(() => {
    mounted = true;
    return () => {
      mounted = false;
    };
  });

  function pendingDuplicate(key: string) {
    try {
      const id = sessionStorage.getItem(key);
      if (!id) return;
      if (/^[A-Za-z0-9_-]{22}$/.test(id))
        return { draftSlugId: id, method: "polis" } satisfies DuplicateBookmark;
      const gathering = /^gathering:([A-Za-z0-9_-]{22})$/.exec(id)?.[1];
      if (gathering)
        return {
          draftSlugId: gathering,
          method: "gathering",
        } satisfies DuplicateBookmark;
      const qv = /^qv:([A-Za-z0-9_-]{22})$/.exec(id)?.[1];
      if (qv)
        return { draftSlugId: qv, method: "qv" } satisfies DuplicateBookmark;
      const comparisons = /^comparisons:([A-Za-z0-9_-]{22})$/.exec(id)?.[1];
      if (comparisons)
        return {
          draftSlugId: comparisons,
          method: "comparisons",
        } satisfies DuplicateBookmark;
    } catch {
      // The current visit can still confirm a write without tab storage.
    }
  }

  function rememberDuplicate({
    key,
    bookmark,
  }: {
    key: string;
    bookmark: DuplicateBookmark | undefined;
  }) {
    try {
      if (bookmark)
        sessionStorage.setItem(
          key,
          bookmark.method === "polis"
            ? bookmark.draftSlugId
            : `${bookmark.method}:${bookmark.draftSlugId}`,
        );
      else sessionStorage.removeItem(key);
    } catch {
      // The current visit also holds the bookmark in memory.
    }
  }

  async function duplicate(
    source?: DuplicateMappingDraftSource & {
      method: DuplicateBookmark["method"];
    },
  ) {
    const key = duplicateKey;
    const { userId, client } = session;
    if (
      !key ||
      !userId ||
      !client ||
      currentDuplicate?.status === "creating" ||
      currentDuplicate?.status === "checking"
    )
      return;
    const project = projectManagementSlugId;
    const locale = getDisplayLocale();
    const prior = currentDuplicate;
    const pending =
      prior && prior.status !== "failed" ? prior : pendingDuplicate(key);
    if (!pending && !source) return;
    const bookmark = pending ?? {
      draftSlugId: generateRandomSlugId(16),
      method: source?.method ?? "polis",
    };
    const { draftSlugId, method } = bookmark;
    const startedOnVisit = visit;
    const active = () =>
      mounted &&
      visit === startedOnVisit &&
      session.userId === userId &&
      duplicateKey === key &&
      !navigating.type;
    let inFlight = {
      key,
      ...bookmark,
      status: pending ? "checking" : "creating",
    } satisfies NonNullable<typeof duplicateState>;
    duplicateState = inFlight;
    rememberDuplicate({ key, bookmark });
    try {
      let confirmed = false;
      if (!pending && source) {
        try {
          const duplicateDraft =
            method === "comparisons"
              ? duplicateComparisonDraft
              : method === "qv"
                ? duplicateQvDraft
                : method === "gathering"
                  ? duplicateGatheringDraft
                  : duplicateMappingDraft;
          const { method: _method, ...target } = source;
          await duplicateDraft({
            client,
            locale,
            body: {
              projectManagementSlugId: project,
              draftSlugId,
              source: target,
            },
          });
          confirmed = true;
        } catch (error) {
          if (active()) session.reportSessionError(error);
          if (!isUncertainWrite(error)) {
            rememberDuplicate({ key, bookmark: undefined });
            if (mounted && duplicateKey === key)
              duplicateState = { key, ...bookmark, status: "failed" };
            return;
          }
        }
      }
      if (!active()) return;
      let destination = managementDraftHref(draftSlugId);
      if (!confirmed) {
        inFlight = { key, ...bookmark, status: "checking" };
        duplicateState = inFlight;
        const scope = {
          client,
          getUserId: () => session.userId,
          draftSlugId,
          locale,
          onSessionError: session.reportSessionError,
        };
        const result =
          method === "comparisons"
            ? await cache.query(comparisonDraftQuery(scope))
            : method === "qv"
              ? await cache.query(qvDraftQuery(scope))
              : method === "gathering"
                ? await cache.query(gatheringDraftQuery(scope))
                : await cache.query(mappingDraftQuery(scope));
        if (!active()) return;
        if (result.kind === "published") {
          destination = managementConversationHref(result.conversationSlugId);
        } else if (
          result.kind !== "draft" ||
          result.draft.projectManagementSlugId !== project
        ) {
          duplicateState = { key, ...bookmark, status: "missing" };
          return;
        }
      }
      refreshDraftOverview({ cache, userId, projectManagementSlugId: project });
      await goto(destination, {
        state: previousScreenState(page.route.id),
      });
      rememberDuplicate({ key, bookmark: undefined });
      if (mounted && duplicateKey === key) duplicateState = undefined;
    } catch {
      if (active()) duplicateState = { key, ...bookmark, status: "uncertain" };
    } finally {
      if (mounted && duplicateState === inFlight)
        duplicateState = { key, ...bookmark, status: "uncertain" };
    }
  }
  const settingsHref = $derived(
    managementProjectSlugHref(projectManagementSlugId, "settings"),
  );
  let settingsOpener: HTMLElement | null = $state(null);
  let openFailed = $state(false);
  async function openSettings(event: MouseEvent) {
    if (
      !isSameTabClick(event) ||
      !(event.currentTarget instanceof HTMLAnchorElement)
    )
      return;
    const destination = event.currentTarget.href;
    event.preventDefault();
    openFailed = false;
    try {
      await goto(destination, {
        reset: false,
        persistState: true,
        state: previousScreenState(page.route.id),
      });
    } catch {
      openFailed = true;
    }
  }
  function focusSettingsOpener() {
    settingsOpener?.focus({ preventScroll: true });
  }
  async function restoreSettingsFocus(hash: string) {
    await tick();
    if (!mounted || settingsOpen) return;
    const opener =
      hash &&
      document.querySelector<HTMLElement>(
        `[data-project-settings-opener="${CSS.escape(hash)}"]`,
      );
    if (opener) opener.focus({ preventScroll: true });
    else focusSettingsOpener();
  }
  afterNavigate(({ from, to }) => {
    visit++;
    if (
      from?.params?.section !== "settings" ||
      to?.params?.section === "settings" ||
      from.params.projectManagementSlugId !== projectManagementSlugId ||
      to?.params?.projectManagementSlugId !== projectManagementSlugId
    )
      return;
    void restoreSettingsFocus(from.url.hash);
  });
  const overviewOptions = $derived(
    projectManagementOverviewOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      projectManagementSlugId,
      locale: getDisplayLocale(),
    }),
  );
  const query = createInfiniteQuery(() => ({
    ...overviewOptions,
    refetchOnMount: "always",
  }));
  const unavailable = $derived(
    isProjectManagementUnavailable({
      error: query.error,
      firstPage: !query.data?.pages.length,
    }),
  );
  const staleCursor = $derived(
    !!query.data?.pages.length && hasHttpStatus(query.error, [400, 409]),
  );
  const showError = $derived(
    query.isError && !unavailable && !(staleCursor && query.isFetching),
  );
  const pages = $derived(
    session.userId &&
      query.data === cache.getQueryData(overviewOptions.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error) || staleCursor)
      ? query.data?.pages
      : undefined,
  );
  const overview = $derived(pages?.[0]);
  const appendFailed = $derived(
    !!overview && showError && query.isFetchNextPageError,
  );
  function cardSlugId(
    conversation: NonNullable<typeof overview>["conversations"][number],
  ) {
    return conversation.status === "draft"
      ? conversation.draftSlugId
      : conversation.conversationSlugId;
  }
  const conversations = $derived([
    ...new Map(
      pages?.flatMap((page) =>
        page.conversations.map((conversation) => [
          cardSlugId(conversation),
          conversation,
        ]),
      ),
    ).values(),
  ]);
  function displayTitle(title: string) {
    return title.trim() || m.project_workspace_activity_untitled();
  }
  const repeatedTitles = $derived.by(() => {
    const seen = new SvelteSet<string>();
    const repeated = new SvelteSet<string>();
    for (const card of conversations) {
      const label = displayTitle(card.title);
      if (seen.has(label)) repeated.add(label);
      seen.add(label);
    }
    return repeated;
  });
  function indexedTitle({
    title,
    position,
  }: {
    title: string;
    position: number;
  }) {
    const label = displayTitle(title);
    return repeatedTitles.has(label)
      ? `${label} · ${projectConversationPosition(position)}`
      : label;
  }
  async function readLifecycle(conversationSlugId: string) {
    // The manager overview reads status on the primary. Do not join a
    // pre-write refresh or treat a missing row as an open activity.
    const requested = overviewOptions;
    const currentScope = () => mounted && requested === overviewOptions;
    await cache.cancelQueries({ queryKey: requested.queryKey, exact: true });
    if (!currentScope()) return;
    const { data } = await query.refetch({ throwOnError: true });
    if (!currentScope()) return;
    const current = data?.pages
      .flatMap((page) => page.conversations)
      .find(
        (row) =>
          row.status !== "draft" &&
          row.conversationSlugId === conversationSlugId,
      );
    if (current)
      return { projectManagementSlugId, isClosed: current.status === "closed" };
  }
  const title = $derived(
    overview?.title ?? m.project_create_projects_heading(),
  );
  async function loadNextPage() {
    const requested = overviewOptions;
    const result = await query.fetchNextPage({ cancelRefetch: false });
    // The observer can switch account, project or language during pagination.
    if (
      mounted &&
      requested === overviewOptions &&
      hasHttpStatus(result.error, 409)
    )
      await query.refetch({ cancelRefetch: false });
  }
</script>

{#snippet editField(target: ProjectSettingsTarget, field: string)}
  {@const label = m.project_summary_edit({ field })}
  <Button
    variant="quiet"
    size="icon"
    href={`${settingsHref}${projectSettingsHash(target)}`}
    data-project-settings-opener={projectSettingsHash(target)}
    aria-label={label}
    title={label}
    aria-haspopup="dialog"
    onclick={openSettings}
  >
    <span class="icon-[lucide--pencil] size-4" aria-hidden="true"></span>
  </Button>
{/snippet}

{#snippet projectHeading(save?: Snippet)}
  <div class="flex flex-wrap items-center justify-between gap-3">
    <ParticipantTranslation
      text={{ title }}
      translation={overview?.translation}
      subject={{ kind: "managed_project", projectManagementSlugId }}
      locale={getDisplayLocale()}
      readScope={JSON.stringify([
        "management-overview",
        session.userId,
        projectManagementSlugId,
      ])}
      refresh={() => query.refetch({ cancelRefetch: false })}
    >
      {#snippet children(text: { title: string }, control: Snippet)}
        <div class="grid min-w-0 gap-1">
          <div class="flex min-w-0 items-center gap-1">
            <WorkspacePageHeading title={text.title} />
            {@render editField("name", m.project_create_name())}
          </div>
          {@render control()}
        </div>
      {/snippet}
    </ParticipantTranslation>
    <div class="flex flex-wrap justify-end gap-2">
      <EmailUpdateLink {projectManagementSlugId} view="new" shortcut />
      {#if session.userId}
        {#key `${session.userId}:${projectManagementSlugId}:${getDisplayLocale()}`}
          <LiveProjectShare
            {projectManagementSlugId}
            userId={session.userId}
            projectTitle={title}
          />
        {/key}
      {/if}
      <Button
        variant="neutral"
        size="control"
        href={settingsHref}
        aria-haspopup="dialog"
        bind:ref={settingsOpener}
        onclick={openSettings}
      >
        <span class="icon-[lucide--settings] size-4" aria-hidden="true"></span>
        {m.project_detail_settings()}
      </Button>
      {@render save?.()}
    </div>
  </div>
  {#if openFailed}
    <p role="alert">{m.authoring_action_failed()}</p>
  {/if}
{/snippet}

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid max-w-[960px] gap-6 p-10
    max-md:px-4 max-md:py-7
  "
>
  {#if unavailable}
    <p role="status">{m.project_create_not_found()}</p>
  {:else}
    {#if overview}
      {#if !settingsOpen && session.userId}
        {#key `${session.userId}:${projectManagementSlugId}`}
          <LiveProjectSettings
            {projectManagementSlugId}
            userId={session.userId}
            focusOpener={focusSettingsOpener}
            overviewHeading={projectHeading}
            {editField}
          />
        {/key}
      {:else}
        {@render projectHeading()}
      {/if}
    {/if}
    {#if showError && !appendFailed}
      <div class="flex flex-wrap items-center gap-3">
        <p role="status">{m.project_create_workspace_error()}</p>
        <Button
          variant="neutral"
          loading={query.isFetching}
          onclick={() => void query.refetch()}
          >{m.project_create_retry()}</Button
        >
      </div>
    {/if}
    {#if overview}
      <section aria-labelledby="conversations-heading" class="grid gap-4">
        <h2 id="conversations-heading" class="text-title-sm font-semibold">
          {m.project_create_conversations()}
        </h2>
        {#if currentDuplicate !== undefined || restoredDuplicate !== undefined}
          <div class="flex flex-wrap items-center gap-2">
            <p role="status" class="text-sm text-ink-light">
              {currentDuplicate?.status === "creating"
                ? m.project_workspace_activity_creating()
                : currentDuplicate?.status === "checking"
                  ? m.mapping_publish_check_pending()
                  : currentDuplicate?.status === "missing"
                    ? m.project_draft_not_found()
                    : currentDuplicate?.status === "failed"
                      ? m.project_workspace_activity_create_error()
                      : m.mapping_duplicate_unconfirmed()}
            </p>
            {#if restoredDuplicate !== undefined || currentDuplicate?.status === "uncertain" || currentDuplicate?.status === "missing"}
              <Button variant="quiet" onclick={() => void duplicate()}>
                {m.project_create_check_again()}
              </Button>
            {/if}
            {#if currentDuplicate?.status === "missing"}
              <Button
                variant="quiet"
                onclick={() => {
                  if (!duplicateKey) return;
                  rememberDuplicate({ key: duplicateKey, bookmark: undefined });
                  duplicateState = undefined;
                }}>{m.mapping_duplicate_stop_checking()}</Button
              >
            {/if}
          </div>
        {/if}
        {#if session.userId}{#key `${session.userId}:${projectManagementSlugId}`}
            <div class="flex flex-wrap gap-2">
              <CreateActivityDraft
                userId={session.userId}
                {projectManagementSlugId}
              />
              <LiveProjectConversationOrder
                userId={session.userId}
                {projectManagementSlugId}
                disabled={overview.publishedCount + overview.draftCount < 2}
              />
            </div>
          {/key}{/if}
        <dl class="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-light">
          <div class="flex gap-2">
            <dt>{m.project_management_drafts()}</dt>
            <dd>{formatAmount(overview.draftCount)}</dd>
          </div>
          <div class="flex gap-2">
            <dt>{m.project_management_published()}</dt>
            <dd>{formatAmount(overview.publishedCount)}</dd>
          </div>
        </dl>
        {#if linkedSources.isError}
          <div class="flex flex-wrap items-center gap-2" role="status">
            <p>{m.linked_picker_title()}: {m.authoring_action_failed()}</p>
            <Button
              variant="neutral"
              onclick={() => void linkedSources.refetch()}
              >{m.auth_retry()}</Button
            >
          </div>
        {/if}
        {#if conversations.length === 0 && !query.hasNextPage && !showError}
          <p role="status">{m.participant_project_empty()}</p>
        {/if}
        {#each conversations as conversation, index (cardSlugId(conversation))}
          {@const cardTitle = indexedTitle({
            title: conversation.title,
            position: index + 1,
          })}
          {@const linkedCard = linkedSourceById.get(cardSlugId(conversation))}
          {@const source = linkedCard?.linkedConversation
            ? linkedSourceById.get(linkedCard.linkedConversation.sourceId)
            : undefined}
          {@const method =
            conversation.conversationType === "prioritizing"
              ? conversation.prioritizationMethod === "qv"
                ? "qv"
                : conversation.prioritizationMethod === "pairwise" ||
                    conversation.prioritizationMethod === "bws"
                  ? "comparisons"
                  : undefined
              : conversation.conversationType}
          <ProjectConversationCard
            conversation={{ ...conversation, title: cardTitle }}
            credit={linkedCard
              ? projectConversationCredit({
                  conversation: linkedCard,
                  liveSource: source,
                  hrefFor: (id) =>
                    source?.status === "draft"
                      ? managementDraftHref(id)
                      : managementConversationHref(id),
                })
              : undefined}
            href={conversation.status === "draft"
              ? managementDraftHref(conversation.draftSlugId)
              : method
                ? managementConversationHref(conversation.conversationSlugId)
                : undefined}
            dir={getTextDirection()}
          >
            {#snippet actions()}
              {#if session.userId}
                {#key `${session.userId}:${projectManagementSlugId}`}
                  <ProjectConversationActions
                    title={cardTitle}
                    published={conversation.status === "draft"
                      ? undefined
                      : {
                          conversationSlugId: conversation.conversationSlugId,
                          isClosed: conversation.status === "closed",
                          method: method === "polis" ? "mapping" : method,
                          readFresh: () =>
                            readLifecycle(conversation.conversationSlugId),
                        }}
                  >
                    {#snippet children(close: CloseActionMenu)}
                      {#if method && conversation.status !== "draft" && conversation.pendingSubmissionCount !== undefined}
                        <Button
                          variant="quiet"
                          size="control"
                          class="
                            min-h-11 w-full justify-start gap-3 px-3 text-start
                            whitespace-normal
                          "
                          href={managementConversationHref(
                            conversation.conversationSlugId,
                            "moderation",
                          )}
                        >
                          <span
                            class={[
                              "icon-[lucide--messages-square]",
                              "size-4 shrink-0",
                            ]}
                            aria-hidden="true"
                          ></span>
                          {m.opinion_feed_title()}
                        </Button>
                      {/if}
                      {#if method}
                        <Button
                          variant="quiet"
                          size="control"
                          class="
                            min-h-11 w-full justify-start gap-3 px-3 text-start
                            whitespace-normal
                          "
                          disabled={restoredDuplicate !== undefined ||
                            (currentDuplicate !== undefined &&
                              currentDuplicate.status !== "failed")}
                          onclick={() => {
                            close(
                              () =>
                                void duplicate(
                                  conversation.status === "draft"
                                    ? {
                                        kind: "draft",
                                        method,
                                        draftSlugId: conversation.draftSlugId,
                                      }
                                    : {
                                        kind: "published",
                                        method,
                                        conversationSlugId:
                                          conversation.conversationSlugId,
                                      },
                                ),
                            );
                          }}
                        >
                          <span
                            class="icon-[lucide--copy] size-4 shrink-0"
                            aria-hidden="true"
                          ></span>
                          {m.project_workspace_activity_duplicate()}
                        </Button>
                      {/if}
                      {#if conversation.status === "draft"}
                        {@const draftSlugId = conversation.draftSlugId}
                        <Button
                          variant="danger"
                          size="control"
                          aria-haspopup="dialog"
                          onclick={() => {
                            close(() => {
                              deletion.open({
                                kind: "draft",
                                projectManagementSlugId,
                                draftSlugId,
                              });
                            });
                          }}
                        >
                          {m.participant_statement_draft_discard()}
                        </Button>
                      {/if}
                    {/snippet}
                  </ProjectConversationActions>
                {/key}
              {/if}
            {/snippet}
            {#snippet next()}
              {#if conversation.status !== "draft" && method && method !== "qv" && conversation.pendingSubmissionCount}
                <Button
                  variant="neutral"
                  size="control"
                  class="
                    max-w-full flex-wrap justify-self-start wrap-anywhere
                    whitespace-normal
                  "
                  href={managementConversationHref(
                    conversation.conversationSlugId,
                    "moderation",
                  )}
                >
                  {m.submission_pending()}
                  <ModerationCount
                    count={conversation.pendingSubmissionCount}
                  />
                </Button>
              {/if}
              {#if session.userId && catalog}
                <CreateActivityDraft
                  {projectManagementSlugId}
                  userId={session.userId}
                  anchorId={cardSlugId(conversation)}
                  catalog={linkedSources.ordered}
                />
              {/if}
            {/snippet}
          </ProjectConversationCard>
        {/each}
        {#if appendFailed}
          <p role="status" class="text-center text-ink-light">
            {m.authoring_action_failed()}
          </p>
        {/if}
        {#if !showError || appendFailed}
          <InfiniteScroll
            auto={false}
            more={query.hasNextPage}
            busy={query.isFetching}
            failed={appendFailed}
            loadMore={() => {
              // A rejected continuation needs a fresh cursor, not the same append.
              if (staleCursor) void query.refetch();
              else void loadNextPage();
            }}
          />
        {/if}
      </section>
    {:else if !showError}
      <p class="sr-only" role="status">{m.project_create_loading()}</p>
      <div aria-hidden="true" class="grid gap-4">
        <Skeleton class="h-8 w-64 max-w-full" />
        <Skeleton class="h-24 w-full rounded-xl" />
        <Skeleton class="h-24 w-full rounded-xl" />
      </div>
    {/if}
  {/if}
</div>
{#if settingsOpen && session.userId}
  {#key `${session.userId}:${projectManagementSlugId}`}
    <LiveProjectSettings
      {projectManagementSlugId}
      userId={session.userId}
      focusOpener={focusSettingsOpener}
    />
  {/key}
{/if}
