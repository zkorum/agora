<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { publishedQvSetupOptions } from "#lib/api/published-qv.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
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
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import PublishedPrioritizationEditor from "./published-prioritization-editor.svelte";
  import PublishedQvResults from "./published-qv-results.svelte";
  import type { PrioritizationDetailsEditor } from "./published-setup-preview.js";
  import QvPluralSettings from "./qv-plural-settings.svelte";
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
  const options = $derived(publishedQvSetupOptions(scope));
  const query = createQuery(() => options);
  const settingsHref = $derived(
    activitySettingsHref({
      conversationSlugId,
      analysisSearch: analysisActive ? page.url.search : undefined,
    }),
  );
  const setup = $derived(
    session.userId &&
      query.data === cache.getQueryData(options.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  let settingsOpener = $state<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  afterNavigate(({ from, to }) => {
    if (
      from?.params?.section === "settings" &&
      to?.params?.section !== "settings" &&
      from.params.conversationSlugId === conversationSlugId &&
      to?.params?.conversationSlugId === conversationSlugId
    )
      settingsOpener?.focus({ preventScroll: true });
  });

  function openSettings(event: MouseEvent) {
    if (!isSameTabClick(event)) return;
    event.preventDefault();
    void goto(settingsHref, {
      reset: false,
      state: previousScreenState(page.route.id),
    });
  }

  async function readFresh() {
    const { queryKey } = options;
    await cache.cancelQueries({ queryKey, exact: true });
    if (queryKey !== options.queryKey) return undefined;
    const { data } = await query.refetch({ throwOnError: true });
    if (
      !data ||
      typeof data === "string" ||
      data.conversationSlugId !== conversationSlugId ||
      queryKey !== options.queryKey
    )
      return undefined;
    return data;
  }
</script>

<svelte:head>
  {#if setup && typeof setup !== "string"}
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
  {#if setup && typeof setup !== "string" && session.userId}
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
        href={managementConversationHref(conversationSlugId)}
        aria-current={!analysisActive ? "page" : undefined}
        >{m.draft_preview_setup()}</Button
      >
      <Button
        variant="neutral"
        href={managementConversationHref(conversationSlugId, "analysis")}
        aria-current={analysisActive ? "page" : undefined}
        >{m.draft_preview_analysis()}</Button
      >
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
        <ModerationLink {conversationSlugId} />
        <PublishedActivityLifecycle
          {conversationSlugId}
          title={setup.conversationTitle}
          isClosed={setup.isClosed}
          method="qv"
          {readFresh}
        />
      {/key}
    </div>
    <p>
      {m.draft_preview_qv()} · {setup.isClosed
        ? m.conversation_status_closed()
        : m.conversation_status_open()}
    </p>
    {#if analysisActive}
      {#key `${session.userId}:${conversationSlugId}`}
        <PublishedQvResults
          isClosed={setup.isClosed}
          scope={{ ...scope, audience: "management" }}
        />
      {/key}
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
    {#if settingsOpen && session.userId}
      {@const userId = session.userId}
      {#key `${userId}:${conversationSlugId}`}
        <PublishedParticipationSettings
          {conversationSlugId}
          projectManagementSlugId={setup.projectManagementSlugId}
          {userId}
        >
          {#snippet resultsSettings()}
            <ResultsVisibilitySettings
              {conversationSlugId}
              method="qv"
              stageForPreview
            />
            <QvPluralSettings {conversationSlugId} {userId} />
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
