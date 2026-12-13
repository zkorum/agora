<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import { publishedMappingSetupOptions } from "#lib/api/published-mapping-setup.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import LiveConversationExport from "./live-conversation-export.svelte";
  import {
    activitySettingsHref,
    managementConversationHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import ModerationLink from "./moderation-link.svelte";
  import {
    isSameTabClick,
    previousScreenState,
  } from "./organization-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityLifecycle from "./published-activity-lifecycle.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedMappingEditor from "./published-mapping-editor.svelte";
  import PublishedMappingReport from "./published-mapping-report.svelte";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import ResultsVisibilitySettings from "./results-visibility-settings.svelte";

  let {
    conversationSlugId,
    analysisActive,
    settingsOpen,
  }: {
    conversationSlugId: string;
    analysisActive: boolean;
    settingsOpen: boolean;
  } = $props();
  let opener = $state<HTMLElement | null>(null);
  const settingsHref = $derived(
    activitySettingsHref({
      conversationSlugId,
      analysisSearch: analysisActive ? page.url.search : undefined,
    }),
  );
  function openSettings(event: MouseEvent) {
    if (!isSameTabClick(event)) return;
    event.preventDefault();
    void goto(settingsHref, {
      reset: false,
      state: previousScreenState(page.route.id),
    });
  }
  async function restoreFocus() {
    await tick();
    opener?.focus({ preventScroll: true });
  }
  afterNavigate(({ from, to }) => {
    if (
      from?.params?.section === "settings" &&
      to?.params?.section !== "settings" &&
      from.params.conversationSlugId === conversationSlugId &&
      to?.params?.conversationSlugId === conversationSlugId
    ) {
      void restoreFocus();
    }
  });
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(
    publishedMappingSetupOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    }),
  );
  const query = createQuery(() => options);
  async function readSetup() {
    return (await query.refetch({ throwOnError: true })).data;
  }
  const setup = $derived(
    session.userId &&
      query.data === cache.getQueryData(options.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );

  async function readFresh() {
    const { queryKey } = options;
    await cache.cancelQueries({ queryKey, exact: true });
    if (queryKey !== options.queryKey) return;
    const data = await readSetup();
    if (queryKey === options.queryKey && data !== "unavailable") return data;
  }
</script>

<svelte:head
  ><title
    >{setup && setup !== "unavailable"
      ? setup.conversationTitle
      : m.draft_preview_setup()} · Agora</title
  ></svelte:head
>
<section
  class="
    mx-auto grid max-w-3xl gap-5 p-4
    md:p-10
  "
>
  {#if query.isError}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="neutral"
      loading={query.isFetching}
      onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
    >
  {/if}
  {#if setup === "unavailable"}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if setup}
    <Button
      class="justify-self-start"
      variant="quiet"
      href={managementProjectSlugHref(setup.projectManagementSlugId)}
      >{m.project_draft_back_to_project()}</Button
    >
    <PublishedConversationHeading
      {analysisActive}
      {conversationSlugId}
      projectManagementSlugId={setup.projectManagementSlugId}
      title={setup.conversationTitle}
      description={setup.conversationBody}
    />
    <div class="flex flex-wrap gap-2">
      <Button
        variant="neutral"
        href={managementConversationHref(conversationSlugId)}
        aria-current={analysisActive ? undefined : "page"}
        >{m.draft_preview_setup()}</Button
      >
      <Button
        variant="neutral"
        href={managementConversationHref(conversationSlugId, "analysis")}
        aria-current={analysisActive ? "page" : undefined}
        >{m.draft_preview_analysis()}</Button
      >
      <ModerationLink {conversationSlugId} />
      {#if analysisActive}
        <Button
          variant="neutral"
          bind:ref={opener}
          href={settingsHref}
          onclick={openSettings}
          aria-haspopup="dialog">{m.conversation_settings_title()}</Button
        >
      {/if}
      {#key `${session.userId}:${conversationSlugId}`}
        <PublishedActivityLifecycle
          {conversationSlugId}
          title={setup.conversationTitle}
          isClosed={setup.isClosed}
          method="mapping"
          {readFresh}
        />
      {/key}
    </div>
    <p
      >{m.project_detail_polis()} · {analysisActive
        ? m.draft_preview_analysis()
        : m.draft_preview_setup()}</p
    >
    {#if analysisActive}
      {#if session.userId}
        {#key `${session.userId}:${conversationSlugId}`}
          <PublishedMappingReport
            scope={{
              client: session.client,
              audience: "management",
              conversationSlugId,
              locale: getDisplayLocale(),
              getUserId: () => session.userId,
              onSessionError: session.reportSessionError,
            }}
          >
            {#snippet exportAction()}
              <LiveConversationExport
                {conversationSlugId}
                activityTitle={setup.conversationTitle}
                audience="management"
              />
            {/snippet}
          </PublishedMappingReport>
        {/key}
      {/if}
    {:else}
      {#if session.userId}
        {#key `${session.userId}:${conversationSlugId}`}
          <PublishedMappingEditor
            {setup}
            {conversationSlugId}
            userId={session.userId}
            {readSetup}
          />
        {/key}
      {/if}
    {/if}
  {:else if !query.isError}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
</section>
{#if settingsOpen && session.userId && setup !== "unavailable"}
  {#key `${session.userId}:${conversationSlugId}`}
    <PublishedParticipationSettings
      {conversationSlugId}
      projectManagementSlugId={typeof setup === "object"
        ? setup.projectManagementSlugId
        : undefined}
      userId={session.userId}
      showMappingResultPreference
    >
      {#snippet resultsSettings()}
        <ResultsVisibilitySettings
          {conversationSlugId}
          method="mapping"
          stageForPreview
        />
      {/snippet}
    </PublishedParticipationSettings>
  {/key}
{/if}
