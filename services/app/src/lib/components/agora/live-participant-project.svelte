<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import {
    type InitialParticipantProject,
    participantProjectPageOptions,
  } from "#lib/api/participant-project-page.js";
  import type { ReadingText } from "#lib/api/participant-translation.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { snapshot } from "$app/navigation";
  import { navigating } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { createGuestVisitRecorder } from "$state/agora/participation-history.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ParticipantPageHeading from "$ui/agora/participant-page-heading.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import AccountVisit from "./account-visit.svelte";
  import ParticipantProjectConversation from "./participant-project-conversation.svelte";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import ParticipantShareControl from "./participant-share-control.svelte";
  import ParticipantTranslation from "./participant-translation.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SubscriptionBell from "./subscription-bell.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    projectAddress,
    locale,
    initial,
  }: {
    projectAddress: string;
    locale: Locale;
    initial: InitialParticipantProject;
  } = $props();
  const client = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const observeTitle = getWorkspaceTitleObserver();
  const cache = useQueryClient();
  const session = getProjectManagementSession();
  const context = getWorkspaceProjects();
  const userId = $derived(context.participantSession.owner.userId);
  let input = $state("");
  let search = $state("");
  snapshot({
    id: "participant-project-search",
    capture: () => ({ input, search }),
    restore: (saved) => {
      input = saved.input;
      search = saved.search;
    },
    reset: () => {
      input = "";
      search = "";
    },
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
    placeholderData: userId
      ? () => {
          // Keep the public first screen while resolving this reader's
          // preferences. Never borrow another account's pages or cursors.
          const first = cache.getQueryData(publicOverview.queryKey)?.pages[0];
          return first?.kind === "overview"
            ? { pages: [first], pageParams: [undefined] }
            : undefined;
        }
      : undefined,
    initialDataUpdatedAt: initial.kind === "loaded" ? initial.updatedAt : 0,
    // A failed SSR read is stale on reconnect/focus, but hydration must not repeat it.
    refetchOnMount: (query) =>
      query.state.data?.pages[0]?.kind !== "initial-failure",
  }));
  const searchResults = createInfiniteQuery(() => ({
    ...participantProjectPageOptions({
      client: userId ? session.client : client,
      userId,
      projectAddress,
      locale,
      search,
    }),
    enabled: browser && !!search,
  }));
  const selected = $derived(search ? searchResults : overview);
  async function loadNextPage() {
    const activeQuery = selected;
    const requestedSearch = search;
    const requestedProject = projectAddress;
    const result = await activeQuery.fetchNextPage();
    if (
      hasHttpStatus(result.error, 409) &&
      requestedSearch === search &&
      requestedProject === projectAddress
    )
      await activeQuery.refetch();
  }
  const page = $derived(overview.data?.pages[0]);
  const unavailable = $derived(page?.kind === "unavailable");
  const project = $derived(
    page?.kind === "overview" ? page.data.project : undefined,
  );
  const publicSlug = $derived(
    publicProjectSlugSchema.safeParse(projectAddress).data,
  );
  const recordGuestVisit = createGuestVisitRecorder(
    () => context.participationHistory,
  );
  function trackInvitation(
    overviewProject: NonNullable<typeof project> | undefined,
  ) {
    return () => {
      const address = projectAddress;
      if (overview.isPlaceholderData) return;
      recordGuestVisit((history) => {
        if (overviewProject) {
          history.recordProjectInvitation({
            projectInvitationAddress: address,
            title: overviewProject.title,
            conversationCount: overviewProject.conversationCount,
          });
        } else {
          history.denyProjectInvitation(address);
        }
      });
    };
  }
  const cards = $derived.by(() => {
    const rows =
      selected.data?.pages.flatMap((result) =>
        "data" in result ? result.data.conversations : [],
      ) ?? [];
    return [...new Map(rows.map((row) => [row.contentVersion, row])).values()];
  });
  const dateFormat = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
  );
</script>

<svelte:head>
  {#if project && !unavailable}<title>{project.title} · Agora</title>{/if}
</svelte:head>

{#snippet skeleton()}
  <div class="grid gap-3" role="status">
    <span class="sr-only">{m.project_create_loading()}</span>
    <div
      aria-hidden="true"
      class="
        h-20 rounded-xl bg-sky-lighter
        motion-safe:animate-pulse
      "
    ></div>
    <div
      aria-hidden="true"
      class="
        h-20 rounded-xl bg-sky-lighter
        motion-safe:animate-pulse
      "
    ></div>
  </div>
{/snippet}

<div
  class="
    grid grid-cols-1 content-start gap-6 p-4
    sm:p-6
    lg:p-10
  "
>
  {#if unavailable}
    <p role="status" {@attach trackInvitation(undefined)}>
      {m.project_create_not_found()}
    </p>
  {:else if project}
    <header
      class="grid min-w-0 grid-cols-1 gap-2"
      {@attach trackInvitation(project)}
    >
      {#key projectAddress}
        {#if !overview.isPlaceholderData}<AccountVisit
            target={{ kind: "project", projectAddress }}
          />{/if}
      {/key}
      <ParticipantTranslation
        text={project}
        translation={overview.isPlaceholderData
          ? undefined
          : project.translation}
        subject={{ kind: "project", projectAddress }}
        {locale}
        readScope={JSON.stringify(["participant-project", projectAddress, ""])}
        refresh={() => overview.refetch({ cancelRefetch: false })}
      >
        {#snippet children(text: ReadingText, control: Snippet)}
          <ParticipantPageHeading
            title={text.title}
            coverImageSrc={project?.bannerImageUrl}
            titleRegionAttachment={observeTitle({ title: text.title })}
          >
            {#snippet titleAction()}
              {#key projectAddress}
                {#if publicSlug && !overview.isPlaceholderData}
                  <ParticipantShareControl
                    compact
                    projectAddress={publicSlug}
                  />
                {/if}
                <div class="flex items-center gap-1">
                  <SubscriptionBell
                    target={{ kind: "project", projectAddress }}
                    title={text.title}
                  />
                  {#if project && !overview.isPlaceholderData}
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
            {/snippet}
          </ParticipantPageHeading>
          {#if text.subtitle}
            <p dir="auto" class="wrap-anywhere text-ink-dark">{text.subtitle}</p
            >
          {/if}
          {#if text.bodyHtml}
            <RichTextDisplay html={text.bodyHtml} />
          {/if}
          {@render control()}
          <ParticipantProjectCredits
            attributions={project?.attributions ?? []}
            source="public-header"
          />
        {/snippet}
      </ParticipantTranslation>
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
            {formatAmount(project.conversationCount)}
          </span>
        </h2>
        {#if project.conversationCount > 0 || search}
          <SearchForm
            label={m.participant_project_search()}
            bind:value={input}
            onsubmit={() => {
              search = input.trim();
            }}
            maxlength={200}
          />
        {/if}
      </div>
      {#each cards as card (card.contentVersion)}
        {@const method = card.method}
        {@const directMethod = method === "polis" || method === "gathering"}
        <ParticipantTranslation
          text={card}
          translation={selected.isPlaceholderData
            ? undefined
            : card.translation}
          subject={card.isIndexed
            ? {
                kind: "conversation",
                conversationSlugId: card.conversationSlugId,
                publicSlug,
              }
            : undefined}
          {locale}
          readScope={JSON.stringify([
            "participant-project",
            projectAddress,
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
              href={card.isIndexed
                ? participantConversationHref({
                    conversationSlugId: card.conversationSlugId,
                    publicSlug,
                  })
                : undefined}
              invitationOnly={!card.isIndexed}
              stats={card.isIndexed ? card.stats : undefined}
              shareConversationSlugId={card.isIndexed &&
              !overview.isPlaceholderData &&
              !selected.isPlaceholderData
                ? card.conversationSlugId
                : undefined}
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
      {#if !selected.data && selected.isPending}
        {@render skeleton()}
      {:else if selected.data && !cards.length && !selected.isError}
        <p class="text-ink-light" role="status">
          {search
            ? m.participant_project_search_empty()
            : m.participant_project_empty()}
        </p>
      {/if}
      {#if selected.isError}
        <p class="text-ink-light" role="alert">{m.authoring_action_failed()}</p>
      {/if}
      <InfiniteScroll
        more={selected.hasNextPage}
        busy={!browser || selected.isFetching}
        failed={selected.isError}
        auto={!navigating.to && !selected.isPlaceholderData}
        loadMore={() => {
          if (
            selected.isError &&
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
  {:else if overview.isError || page?.kind === "initial-failure"}
    <p role="alert">{m.authoring_action_failed()}</p>
    <div
      ><Button
        variant="neutral"
        disabled={!browser || overview.isFetching}
        onclick={() => void overview.refetch()}>{m.auth_retry()}</Button
      ></div
    >
  {:else}
    {@render skeleton()}
  {/if}
</div>
