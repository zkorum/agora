<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { managementConversationMethodOptions } from "#lib/api/management-conversation-method.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import { page } from "$app/state";

  import ManagedComparisonModeration from "./managed-comparison-moderation.svelte";
  import ManagedGatheringResponses from "./managed-gathering-responses.svelte";
  import ManagedMappingModeration from "./managed-mapping-moderation.svelte";
  import type { ManagementConversationSection } from "./management-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityReadState from "./published-activity-read-state.svelte";
  import PublishedComparisonSetup from "./published-comparison-setup.svelte";
  import PublishedGatheringSetup from "./published-gathering-setup.svelte";
  import PublishedMappingSetup from "./published-mapping-setup.svelte";
  import { providePublishedPreviewSettings } from "./published-preview-settings.svelte.js";
  import PublishedQvSetup from "./published-qv-setup.svelte";
  import PublishedResultContributors from "./published-result-contributors.svelte";
  import PublishedSettingsReview from "./published-settings-review.svelte";
  import { hasSurveyQuestionBookmark } from "./ranking-source-navigation.js";

  let {
    conversationSlugId: routeConversationSlugId,
    section,
  }: {
    conversationSlugId: string;
    section: ManagementConversationSection | undefined;
  } = $props();
  // The route keys this instance by user and activity. SvelteKit can clear the
  // route params before teardown on Back, but section changes stay reactive.
  const conversationSlugId = untrack(() => routeConversationSlugId);
  const session = getProjectManagementSession();
  providePublishedPreviewSettings();
  const settingsOpen = $derived(
    section === "settings" ||
      (section === "analysis" && hasSurveyQuestionBookmark(page.url)),
  );
  const analysisActive = $derived(
    section === "analysis" ||
      (settingsOpen && page.url.searchParams.get("from") === "analysis"),
  );
  const query = createQuery(() =>
    managementConversationMethodOptions({
      client: session.client,
      getUserId: () => session.userId,
      body: {
        conversationSlugId,
        section:
          section === "moderation"
            ? section
            : analysisActive
              ? "analysis"
              : "setup",
      },
      onSessionError: session.reportSessionError,
    }),
  );
  const method = $derived(
    !query.isError || isTransientReadFailure(query.error)
      ? query.data
      : undefined,
  );
</script>

{#if method && method !== "unavailable" && session.userId && section !== "moderation"}
  <PublishedSettingsReview
    {conversationSlugId}
    userId={session.userId}
    {method}
  />
  <PublishedResultContributors
    {conversationSlugId}
    {method}
    userId={session.userId}
  />
{/if}
<PublishedActivityReadState
  {query}
  available={method && method !== "unavailable"}
/>
{#if method === "gathering"}
  {#if analysisActive || section === "moderation"}
    <ManagedGatheringResponses
      {conversationSlugId}
      section={section === "moderation" ? "moderation" : "analysis"}
      {settingsOpen}
    />
  {:else}
    <PublishedGatheringSetup {conversationSlugId} {section} />
  {/if}
{:else if method === "comparisons" || (method === "qv" && section === "moderation")}
  {#if section === "moderation"}
    <ManagedComparisonModeration {conversationSlugId} />
  {:else}
    <PublishedComparisonSetup
      {conversationSlugId}
      {analysisActive}
      {settingsOpen}
    />
  {/if}
{:else if method === "polis"}
  {#if section === "moderation"}
    <ManagedMappingModeration {conversationSlugId} />
  {:else}
    <PublishedMappingSetup
      {conversationSlugId}
      {analysisActive}
      {settingsOpen}
    />
  {/if}
{:else if method === "qv"}
  <PublishedQvSetup {conversationSlugId} {analysisActive} {settingsOpen} />
{/if}
