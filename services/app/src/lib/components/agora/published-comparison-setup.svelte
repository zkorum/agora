<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import { publishedComparisonSetupOptions } from "#lib/api/published-comparison.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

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
  import PublishedComparisonReport from "./published-comparison-report.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import PublishedPrioritizationEditor from "./published-prioritization-editor.svelte";
  import type { PrioritizationDetailsEditor } from "./published-setup-preview.js";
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
  const session = getProjectManagementSession();
  let editor = $state<PrioritizationDetailsEditor>();
  const preview = $derived(editor?.previewContent());
  const cache = useQueryClient();
  const scope = $derived.by(() => {
    const userId = session.userId;
    return {
      client: session.client,
      getUserId: () => (session.userId === userId ? userId : undefined),
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    };
  });
  const options = $derived(publishedComparisonSetupOptions(scope));
  const query = createQuery(() => options);
  const setup = $derived(
    session.userId &&
      query.data === cache.getQueryData(options.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  let settingsOpener = $state<HTMLAnchorElement | HTMLButtonElement | null>(
    null,
  );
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
  afterNavigate(({ from, to }) => {
    if (
      from?.params?.section === "settings" &&
      from.params.conversationSlugId === conversationSlugId &&
      to?.params?.conversationSlugId === conversationSlugId &&
      to.params.section !== "settings"
    ) {
      void restoreSettingsFocus();
    }
  });

  async function restoreSettingsFocus() {
    await tick();
    settingsOpener?.focus({ preventScroll: true });
  }

  async function readFresh() {
    const { queryKey } = options;
    await cache.cancelQueries({ queryKey, exact: true });
    if (queryKey !== options.queryKey) return undefined;
    const { data } = await query.refetch({ throwOnError: true });
    if (queryKey !== options.queryKey || data?.kind !== "comparisons") return;
    return data;
  }
</script>

<svelte:head>
  {#if setup?.kind === "comparisons"}
    <title>{setup.conversationTitle} · Agora</title>
  {/if}
</svelte:head>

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
  {#if setup?.kind === "comparisons" && session.userId}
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
      title={preview?.title ?? setup.conversationTitle}
      description={preview?.description ?? setup.conversationBody}
    />
    <div class="flex flex-wrap gap-2">
      <Button
        variant="neutral"
        href={managementConversationHref(
          conversationSlugId,
          analysisActive ? undefined : "analysis",
        )}
        >{analysisActive
          ? m.draft_preview_setup()
          : m.draft_preview_analysis()}</Button
      >
      <ModerationLink {conversationSlugId} />
      {#if analysisActive}
        <Button
          variant="neutral"
          bind:ref={settingsOpener}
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
          method="comparisons"
          {readFresh}
        />
      {/key}
    </div>
    <p>
      {prioritizationMethodLabel(setup.comparisonMethod)} · {setup.isClosed
        ? m.conversation_status_closed()
        : m.conversation_status_open()}
    </p>
    {#if analysisActive}
      <PublishedComparisonReport
        scope={{
          client: session.client,
          conversationSlugId,
          locale: getDisplayLocale(),
          audience: "management",
          getUserId: () => session.userId,
          onSessionError: session.reportSessionError,
        }}
      />
    {:else}
      {#key `${session.userId}:${conversationSlugId}`}
        <PublishedPrioritizationEditor
          bind:this={editor}
          userId={session.userId}
          {conversationSlugId}
          {setup}
          stale={query.isError || query.isFetching}
          {readFresh}
        />
      {/key}
    {/if}
    {#if settingsOpen}
      {#key `${session.userId}:${conversationSlugId}`}
        <PublishedParticipationSettings
          {conversationSlugId}
          projectManagementSlugId={setup.projectManagementSlugId}
          userId={session.userId}
        >
          {#snippet resultsSettings()}
            <ResultsVisibilitySettings
              stageForPreview
              {conversationSlugId}
              method="comparisons"
            />
          {/snippet}
        </PublishedParticipationSettings>
      {/key}
    {/if}
  {:else if setup}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if !query.isError}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
</section>
