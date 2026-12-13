<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { publishedGatheringSetupOptions } from "#lib/api/published-gathering.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import CreateActivityDraft from "./create-activity-draft.svelte";
  import {
    managementConversationHref,
    type ManagementConversationSection,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import ModerationLink from "./moderation-link.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityLifecycle from "./published-activity-lifecycle.svelte";
  import PublishedGatheringEditor from "./published-gathering-editor.svelte";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import ResultsVisibilitySettings from "./results-visibility-settings.svelte";

  let {
    conversationSlugId,
    section,
  }: {
    conversationSlugId: string;
    section: ManagementConversationSection | undefined;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(
    publishedGatheringSetupOptions({
      client: session.client,
      getUserId: () => session.userId,
      conversationSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    }),
  );
  const query = createQuery(() => options);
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
    if (queryKey !== options.queryKey) return undefined;
    const { data } = await query.refetch({ throwOnError: true });
    if (queryKey === options.queryKey && data?.kind === "gathering")
      return data;
  }
</script>

<svelte:head>
  {#if setup?.kind === "gathering"}<title
      >{setup.conversationTitle} · Agora</title
    >{/if}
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
  {#if setup?.kind === "gathering" && session.userId}
    <Button
      class="justify-self-start"
      variant="quiet"
      href={managementProjectSlugHref(setup.projectManagementSlugId)}
      >{m.project_draft_back_to_project()}</Button
    >
    {#key `${session.userId}:${conversationSlugId}`}
      <PublishedGatheringEditor
        {setup}
        {conversationSlugId}
        userId={session.userId}
        {readFresh}
      >
        <div class="flex flex-wrap gap-2">
          <Button
            variant="neutral"
            href={managementConversationHref(conversationSlugId, "analysis")}
          >
            {m.draft_preview_analysis()}
          </Button>
          <ModerationLink {conversationSlugId} />
          <PublishedActivityLifecycle
            {conversationSlugId}
            title={setup.conversationTitle}
            isClosed={setup.isClosed}
            method="gathering"
            {readFresh}
          />
        </div>
        <p>
          {m.project_detail_gathering()} · {setup.isClosed
            ? m.conversation_status_closed()
            : m.conversation_status_open()}
        </p>
      </PublishedGatheringEditor>
      <CreateActivityDraft
        projectManagementSlugId={setup.projectManagementSlugId}
        userId={session.userId}
        sourceConversationSlugId={conversationSlugId}
      />
      {#if section === "settings"}
        <PublishedParticipationSettings
          {conversationSlugId}
          projectManagementSlugId={setup.projectManagementSlugId}
          userId={session.userId}
        >
          {#snippet resultsSettings()}
            <ResultsVisibilitySettings
              {conversationSlugId}
              method="gathering"
              stageForPreview
            />
          {/snippet}
        </PublishedParticipationSettings>
      {/if}
    {/key}
  {:else if setup}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if !query.isError}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
</section>
