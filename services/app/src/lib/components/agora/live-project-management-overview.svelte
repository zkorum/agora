<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onMount, type Snippet, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import type { DraftType } from "#lib/api/agora/projects.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { duplicateComparisonDraft } from "#lib/api/comparison-draft.js";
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
  import { prioritizingDraftQuery } from "#lib/api/prioritizing-draft.js";
  import {
    isProjectManagementUnavailable,
    projectManagementOverviewOptions,
  } from "#lib/api/project-management-overview.js";
  import { duplicateQvDraft } from "#lib/api/qv-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    type LinkedConversationSuggestion,
    managementActivityKey,
  } from "$logic/agora/linked-conversation.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";
  import type { CloseActionMenu } from "$ui/agora/view-types.js";
  import { observeWorkspaceStickyRow } from "$ui/agora/workspace-action-placement.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import { observePinnedHeight } from "$ui/shared/observe-pinned-height.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { shortSlugIdSchema } from "../../../../../shared/src/types/zod-slug-id.js";
  import { closingExpandsVisibility } from "./conversation-preferences.js";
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
  import ProjectReadState from "./project-read-state.svelte";
  import {
    projectSettingsHash,
    type ProjectSettingsTarget,
  } from "./project-settings-target.js";
  import { getDeletionDialog } from "./workspace-deletion-context.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId: routeProjectSlugId,
    settingsOpen,
  }: { projectSlugId: string; settingsOpen: boolean } = $props();
  let canPinActivities = $state(false);
  const observePinning = observePinnedHeight(
    (height) => (canPinActivities = height > 0),
  );
  // The parent keys the editor by user and project. Keep its links valid if
  // SvelteKit clears the route params before teardown, but track settingsOpen.
  const projectSlugId = untrack(() => routeProjectSlugId);
  const session = getProjectManagementSession();
  const deletion = getDeletionDialog();
  const cache = useQueryClient();
  const linkedSources = createLinkedConversationCatalog(() => projectSlugId);
  let activityCreator = $state.raw<{
    canOpenPicker: () => boolean;
    openPicker: (option: LinkedConversationSuggestion) => void;
  }>();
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
      ? `agora.pending-mapping-duplicate:${session.userId}:${projectSlugId}`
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

  function pendingDuplicate(key: string): DuplicateBookmark | undefined {
    try {
      const stored = sessionStorage.getItem(key);
      if (!stored) return;
      const separator = stored.indexOf(":");
      const draftSlugId = shortSlugIdSchema.safeParse(
        stored.slice(separator + 1),
      ).data;
      if (!draftSlugId) return;
      if (separator === -1) return { method: "polis", draftSlugId };
      const method = stored.slice(0, separator);
      if (method === "gathering" || method === "qv" || method === "comparisons")
        return { method, draftSlugId };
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
    const project = projectSlugId;
    const locale = getDisplayLocale();
    const prior = currentDuplicate;
    const pending =
      prior && prior.status !== "failed" ? prior : pendingDuplicate(key);
    if (!pending && !source) return;
    const bookmark = pending ?? {
      draftSlugId: generateRandomSlugId(),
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
              projectSlugId: project,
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
          method === "comparisons" || method === "qv"
            ? await cache.query(
                prioritizingDraftQuery({ scope, initial: method }),
              )
            : method === "gathering"
              ? await cache.query(gatheringDraftQuery(scope))
              : await cache.query(mappingDraftQuery(scope));
        if (!active()) return;
        if (result.kind === "published") {
          destination = managementConversationHref(result.conversationSlugId);
        } else if (
          result.kind !== "draft" ||
          result.draft.projectSlugId !== project
        ) {
          duplicateState = { key, ...bookmark, status: "missing" };
          return;
        }
      }
      refreshDraftOverview({ cache, userId, projectSlugId: project });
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
    managementProjectSlugHref(projectSlugId, "settings"),
  );
  let layout = $state<"list" | "grid">("list");
  let settingsOpener: HTMLElement | null = $state(null);
  let openFailed = $state(false);
  let openingSettings = $state(false);
  async function openSettings(event: MouseEvent) {
    if (
      !isSameTabClick(event) ||
      !(event.currentTarget instanceof HTMLAnchorElement)
    )
      return;
    const destination = event.currentTarget.href;
    event.preventDefault();
    openFailed = false;
    openingSettings = true;
    try {
      await goto(destination, {
        reset: false,
        persistState: true,
        state: previousScreenState(page.route.id),
      });
    } catch {
      openFailed = true;
    } finally {
      openingSettings = false;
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
      from.params.projectSlugId !== projectSlugId ||
      to?.params?.projectSlugId !== projectSlugId
    )
      return;
    void restoreSettingsFocus(from.url.hash);
  });
  const overviewOptions = $derived(
    projectManagementOverviewOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      projectSlugId,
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
    showReadRetry(query) && !unavailable && !(staleCursor && query.isFetching),
  );
  const pages = $derived(
    session.userId &&
      query.data === cache.getQueryData(overviewOptions.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error) || staleCursor)
      ? query.data?.pages
      : undefined,
  );
  const overview = $derived(pages?.[0]);
  let projectSettings = $state.raw<{
    saveBeforeActivityDraft: (dismissPicker: () => void) => Promise<boolean>;
  }>();
  const beforeCreate = $derived(
    overview?.publishedCount === 0
      ? projectSettings?.saveBeforeActivityDraft
      : undefined,
  );
  const appendFailed = $derived(
    !!overview && showError && query.isFetchNextPageError,
  );
  const conversations = $derived([
    ...new Map(
      pages?.flatMap((page) =>
        page.conversations.map((conversation) => [
          managementActivityKey(conversation),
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
      return { projectSlugId, isClosed: current.status === "closed" };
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

{#snippet editField(
  target: ProjectSettingsTarget,
  field: string,
  content?: string | Snippet,
)}
  {@const label =
    typeof content === "string" ? content : m.project_summary_edit({ field })}
  <Button
    variant={typeof content === "string" ? "quiet" : "unstyled"}
    size="control"
    class={typeof content === "string"
      ? "max-w-full px-1 text-start text-sm whitespace-normal"
      : [
          `
            rounded-lg text-ink-light
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary-base
          `,
          content
            ? `
              inline-flex min-h-10 w-fit max-w-full min-w-0 items-center gap-2
              justify-self-start pe-2 text-start
              hover:bg-sky-lightest
              focus-visible:bg-sky-lightest
            `
            : `
              absolute inset-0 flex items-start justify-end pe-2 pt-1
              hover:text-primary-dark
            `,
        ]}
    href={`${settingsHref}${projectSettingsHash(target)}`}
    data-project-settings-opener={projectSettingsHash(target)}
    aria-label={label}
    title={label}
    aria-haspopup="dialog"
    onclick={openSettings}
  >
    {#if typeof content === "string"}
      <Icon name="plus" size={16} />{content}
    {:else}
      {@render content?.()}
      <span class="icon-[lucide--pencil] size-4 shrink-0" aria-hidden="true"
      ></span>
    {/if}
  </Button>
{/snippet}

{#snippet projectHeading(stagedTitle?: string)}
  <ParticipantTranslation
    text={{ title: stagedTitle ?? title }}
    translation={stagedTitle === undefined ? overview?.translation : undefined}
    subject={{ kind: "managed_project", projectSlugId }}
    locale={getDisplayLocale()}
    readScope={JSON.stringify([
      "management-overview",
      session.userId,
      projectSlugId,
    ])}
    refresh={() => query.refetch({ cancelRefetch: false })}
  >
    {#snippet children(text: { title: string }, control: Snippet)}
      {#snippet projectName()}
        <WorkspacePageHeading title={text.title} size="small" />
      {/snippet}
      <div class="grid min-w-0 grid-cols-1 gap-1">
        {@render editField("name", m.project_create_name(), projectName)}
        {@render control()}
      </div>
    {/snippet}
  </ParticipantTranslation>
  {#if openFailed}
    <p role="alert">{m.authoring_action_failed()}</p>
  {/if}
{/snippet}

{#snippet settingsTrigger()}
  <Button
    variant="neutral"
    size="icon"
    href={settingsHref}
    aria-haspopup="dialog"
    aria-label={m.project_detail_settings()}
    title={m.project_detail_settings()}
    bind:ref={settingsOpener}
    onclick={openSettings}
  >
    <span class="icon-[lucide--sliders-horizontal] size-4.5" aria-hidden="true"
    ></span>
  </Button>
{/snippet}

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid max-w-[1008px] grid-cols-1 gap-6 px-[clamp(16px,3vw,24px)] pt-6
    pb-12
    max-md:gap-4 max-md:pt-4
  "
>
  {#if !unavailable && session.userId}
    {@const userId = session.userId}
    <LiveProjectShare {projectSlugId} {userId} projectTitle={title}>
      {#snippet children(share: Snippet, linkSettings: Snippet | undefined)}
        <LiveProjectSettings
          bind:this={projectSettings}
          {projectSlugId}
          {userId}
          focusOpener={focusSettingsOpener}
          overviewHeading={projectHeading}
          overviewReady={!!overview}
          {settingsOpen}
          {openingSettings}
          {openSettings}
          {settingsTrigger}
          {editField}
          {linkSettings}
        >
          {#snippet actions()}
            {@render settingsTrigger()}
            <EmailUpdateLink {projectSlugId} view="new" shortcut />
            {@render share()}
          {/snippet}
        </LiveProjectSettings>
      {/snippet}
    </LiveProjectShare>
  {/if}
  <ProjectReadState
    view="management"
    missing={unavailable}
    ready={!!overview}
    failed={showError && !appendFailed}
    loading={query.isFetching}
    retry={() => void query.refetch()}
  />
  {#if overview}
    <section
      aria-labelledby="conversations-heading"
      class="
        @container grid min-w-0 grid-cols-1 gap-4 rounded-2xl border
        border-sky-lighter bg-sky-off-white p-[clamp(16px,3vw,40px)]
      "
    >
      <header
        data-workspace-sticky
        {@attach observePinning}
        {@attach canPinActivities && observeWorkspaceStickyRow}
        class={[
          `
            flex flex-wrap items-center justify-between gap-3 border-b
            border-sky-lighter pb-3
            md:-mt-3 md:bg-sky-off-white md:pt-3
          `,
          canPinActivities &&
            `
              md:sticky md:top-0 md:z-10
              md:[&~*_:is(a,button)]:scroll-mt-36
            `,
        ]}
      >
        <div
          class="
            flex flex-col gap-x-3 gap-y-1
            @lg:flex-row @lg:flex-wrap @lg:items-center
          "
        >
          <h2
            id="conversations-heading"
            class="text-lg font-semibold text-ink-darker"
          >
            {m.project_create_conversations()}
          </h2>
          <dl class="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-light">
            <div class="flex items-center gap-1">
              <dt>{m.project_management_drafts()}</dt>
              <dd class="rounded-sm bg-sky-lighter px-1 text-xs"
                ><AnimatedAmount amount={overview.draftCount} /></dd
              >
            </div>
            <div class="flex items-center gap-1">
              <dt>{m.project_management_published()}</dt>
              <dd class="rounded-sm bg-sky-lighter px-1 text-xs"
                ><AnimatedAmount amount={overview.publishedCount} /></dd
              >
            </div>
          </dl>
        </div>
        {#if session.userId}
          <div
            class="
              ms-auto flex max-w-full flex-wrap items-center justify-end gap-2
            "
          >
            <RefreshButton
              onrefresh={() =>
                Promise.all([
                  query.refetch({ cancelRefetch: false }),
                  linkedSources.refresh(),
                ])}
              disabled={query.isFetchingNextPage}
            />
            <SegmentedControl
              appearance="icon"
              rootProps={{
                dir: getTextDirection(),
                class: "hidden @lg:flex",
              }}
              value={layout}
              label={m.collection_layout()}
              items={[
                { value: "list", label: m.collection_list() },
                { value: "grid", label: m.collection_grid() },
              ]}
              onchange={(next: string) => {
                if (next === "list" || next === "grid") layout = next;
              }}
            >
              {#snippet itemContent(item: SegmentedControlItem)}
                <Icon
                  name={item.value === "grid" ? "grid" : "list"}
                  size={20}
                />
              {/snippet}
            </SegmentedControl>
            {#if overview.publishedCount + overview.draftCount > 1}
              <LiveProjectConversationOrder
                userId={session.userId}
                {projectSlugId}
                disabled={false}
              />
            {/if}
            <CreateActivityDraft
              {beforeCreate}
              bind:this={activityCreator}
              userId={session.userId}
              {projectSlugId}
              {catalog}
            />
          </div>
        {/if}
      </header>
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
          {#if restoredDuplicate !== undefined || currentDuplicate?.status === "uncertain" || currentDuplicate?.status === "missing" || currentDuplicate?.status === "checking"}
            <Button
              variant="quiet"
              loading={currentDuplicate?.status === "checking"}
              onclick={() => void duplicate()}
            >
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
      {#if linkedSources.isError}
        <ReadRetry
          message={`${m.linked_picker_title()}: ${m.authoring_action_failed()}`}
          loading={linkedSources.isFetching}
          retry={linkedSources.refetch}
        />
      {/if}
      {#if conversations.length}
        <div
          class={[
            "grid min-w-0 grid-cols-1 gap-4",
            layout === "grid" && "@lg:grid-cols-2",
          ]}
        >
          {#each conversations as conversation, index (managementActivityKey(conversation))}
            {@const anchorId = managementActivityKey(conversation)}
            {@const cardTitle = indexedTitle({
              title: conversation.title,
              position: index + 1,
            })}
            {@const linkedCard = linkedSourceById.get(anchorId)}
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
                  {#key `${session.userId}:${projectSlugId}`}
                    <ProjectConversationActions
                      title={cardTitle}
                      sourceType={linkedCard?.conversationType}
                      canCreate={activityCreator?.canOpenPicker() ?? false}
                      oncreate={(targetType: DraftType) => {
                        activityCreator?.openPicker({
                          targetType,
                          sourceId: anchorId,
                        });
                      }}
                      published={conversation.status === "draft"
                        ? undefined
                        : {
                            conversationSlugId: conversation.conversationSlugId,
                            publicSlug: overview.publicSlug,
                            expandsVisibility: closingExpandsVisibility({
                              directoryVisibility: overview.directoryVisibility,
                              isIndexed: conversation.isIndexed,
                              shareWhenClosed: conversation.shareWhenClosed,
                            }),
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
                              min-h-11 w-full justify-start gap-3 text-start
                              [&&]:px-3 [&&]:whitespace-normal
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
                            {m.project_conversation_actions_moderate()}
                          </Button>
                        {/if}
                        {#if method}
                          <Button
                            variant="quiet"
                            size="control"
                            class="
                              min-h-11 w-full justify-start gap-3 text-start
                              [&&]:px-3 [&&]:whitespace-normal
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
                            {conversation.status === "draft"
                              ? m.project_workspace_draft_duplicate()
                              : m.project_workspace_activity_duplicate()}
                          </Button>
                        {/if}
                        {#if conversation.status === "draft"}
                          {@const draftSlugId = conversation.draftSlugId}
                          {#if method}
                            <hr class="my-1 border-sky-lighter" />
                          {/if}
                          <Button
                            variant="quiet"
                            size="control"
                            class="
                              min-h-11 w-full justify-start gap-3 text-start
                              [&&]:px-3 [&&]:whitespace-normal
                              [&&]:text-red-darkest
                              [&&]:hover:bg-red-lightest
                            "
                            aria-haspopup="dialog"
                            onclick={() => {
                              close(() => {
                                deletion.open({
                                  kind: "draft",
                                  projectSlugId,
                                  draftSlugId,
                                });
                              });
                            }}
                          >
                            <span
                              class="icon-[lucide--trash-2] size-4 shrink-0"
                              aria-hidden="true"
                            ></span>
                            {m.participant_statement_draft_discard()}…
                          </Button>
                        {/if}
                      {/snippet}
                    </ProjectConversationActions>
                  {/key}
                {/if}
              {/snippet}
              {#snippet pendingSubmissions()}
                {#if conversation.status !== "draft" && method && method !== "qv" && conversation.pendingSubmissionCount}
                  <p
                    class="
                      flex min-w-0 flex-wrap items-center gap-2 text-sm
                      wrap-anywhere text-ink-light
                    "
                  >
                    {m.submission_pending()}
                    <ModerationCount
                      count={conversation.pendingSubmissionCount}
                    />
                  </p>
                {/if}
              {/snippet}
              {#snippet next()}
                {#if session.userId && catalog}
                  <CreateActivityDraft
                    {beforeCreate}
                    {projectSlugId}
                    userId={session.userId}
                    {anchorId}
                    catalog={linkedSources.ordered}
                  />
                {/if}
              {/snippet}
            </ProjectConversationCard>
          {/each}
        </div>
      {/if}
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
          loadingMore={query.isFetchingNextPage || staleCursor}
          failed={appendFailed}
          loadMore={() => {
            // A rejected continuation needs a fresh cursor, not the same append.
            if (staleCursor) void query.refetch();
            else void loadNextPage();
          }}
        />
      {/if}
      {#if session.userId && !query.hasNextPage && !appendFailed}
        <CreateActivityDraft
          {beforeCreate}
          shortcuts
          userId={session.userId}
          {projectSlugId}
        />
      {/if}
    </section>
  {/if}
</div>
