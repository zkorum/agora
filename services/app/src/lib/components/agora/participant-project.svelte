<script lang="ts">
  import { onMount } from "svelte";

  import type {
    ParticipantConversationCard,
    ParticipantProject,
  } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { getProjectBodyDisplayHtml } from "$logic/agora/project-rich-text.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import SearchField from "$ui/shared/search-field.svelte";

  import ParticipantProjectConversation from "./participant-project-conversation.svelte";
  import ParticipantProjectHeader from "./participant-project-header.svelte";
  import { participantProjectContent } from "./participant-project-presentation.js";

  let {
    project,
    conversations,
  }: {
    project: ParticipantProject;
    conversations: readonly ParticipantConversationCard[];
  } = $props();
  const { participantSession, participationHistory } = getWorkspaceProjects();
  onMount(() => {
    participationHistory.record({ projectSlug: project.projectSlug });
  });
  const content = $derived(participantProjectContent(project));
  const bodyHtml = $derived(getProjectBodyDisplayHtml(content.body));
  const dateFormat = $derived(
    new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }),
  );
  let search = $state("");
  const matches = $derived.by(() => {
    const query = search.trim();
    if (!query) return conversations;

    const locale = getLocale();
    const normalize = (text: string) =>
      text.normalize().toLocaleLowerCase(locale);
    const needle = normalize(query);
    return conversations.filter(
      ({ setup }) =>
        normalize(setup.title).includes(needle) ||
        normalize(setup.description).includes(needle),
    );
  });
</script>

<svelte:head><title>{content.title} · Agora</title></svelte:head>

<div
  class="
    grid content-start gap-6 p-4
    sm:p-6
    lg:p-10
  "
>
  <ParticipantProjectHeader
    {project}
    title={content.title}
    emailPreferences={participantSession.emailPreferences}
  >
    {#snippet description()}
      {#if bodyHtml}
        <!-- Display HTML has been sanitized and linkified by getProjectBodyDisplayHtml. -->
        <div dir="auto" class="agora-rich-text text-ink-light"
          >{@html bodyHtml}</div
        >
      {/if}
    {/snippet}
  </ParticipantProjectHeader>
  <section class="grid gap-3" aria-labelledby="participant-activities">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2
        id="participant-activities"
        class="flex items-center gap-2 text-lg font-semibold"
      >
        {m.project_create_conversations()}
        <span
          class="
            rounded-sm bg-sky-lighter px-1 text-xs font-normal text-ink-light
          ">{formatAmount(conversations.length)}</span
        >
      </h2>
      {#if conversations.length}
        <SearchField
          label={m.participant_project_search()}
          bind:value={search}
        />
      {/if}
    </div>
    {#each matches as conversation (conversation.id)}
      <ParticipantProjectConversation
        {conversation}
        {dateFormat}
        historyTab={page.url.searchParams.get("from") === "history"
          ? page.url.searchParams.get("tab") === "activities"
            ? "activities"
            : "projects"
          : undefined}
      />
    {:else}
      <p class="text-ink-light" role="status">
        {conversations.length
          ? m.participant_project_search_empty()
          : m.participant_project_empty()}
      </p>
    {/each}
  </section>
</div>
