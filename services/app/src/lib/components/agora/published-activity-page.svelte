<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { managementConversationMethodOptions } from "#lib/api/management-conversation-method.js";
  import { projectManagementNavigationOptions } from "#lib/api/project-management-navigation.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import Button from "$ui/shared/button.svelte";
  import {
    adaptivePillLinkClass,
    adaptivePillListClass,
  } from "$ui/shared/tabs.svelte";

  import ManagedComparisonModeration from "./managed-comparison-moderation.svelte";
  import ManagedGatheringResponses from "./managed-gathering-responses.svelte";
  import ManagedMappingModeration from "./managed-mapping-moderation.svelte";
  import {
    managementConversationHref,
    type ManagementConversationSection,
    managementConversationTab,
  } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import ModerationLink from "./moderation-link.svelte";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityReadState from "./published-activity-read-state.svelte";
  import PublishedComparisonSetup from "./published-comparison-setup.svelte";
  import PublishedGatheringSetup from "./published-gathering-setup.svelte";
  import PublishedMappingSetup from "./published-mapping-setup.svelte";
  import PublishedQvSetup from "./published-qv-setup.svelte";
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
  const projects = getProjectManagementList();
  const toolbar = getManagementToolbar();
  const tab = $derived(managementConversationTab({ section, url: page.url }));
  const analysisActive = $derived(tab === "analysis");
  const enteredOnModeration = untrack(() => tab === "moderation");
  function resolveSection(value: typeof tab) {
    return createQuery(() => ({
      ...managementConversationMethodOptions({
        client: session.client,
        getUserId: () => session.userId,
        body: { conversationSlugId, section: value },
        onSessionError: session.reportSessionError,
      }),
      select: undefined,
      enabled:
        !!session.userId &&
        !!session.client &&
        (tab === value || (value === "setup" && moderationSetup)),
    }));
  }
  const moderation = resolveSection("moderation");
  const analysis = resolveSection("analysis");
  let previousAdmission = $state.raw<typeof moderation>();
  const moderationProjectSlugId = $derived.by(() => {
    if (tab !== "moderation") return;
    const result = readSection(moderation);
    if (!result || result === "unavailable") return;
    return result.projectSlugId;
  });
  const navigation = createQuery(() => ({
    ...projectManagementNavigationOptions({
      ...scope,
      projectSlugId: moderationProjectSlugId,
    }),
    enabled: false,
  }));
  const moderationAccess = $derived.by(() => {
    if (!moderationProjectSlugId) return;
    if (projects.denied || projects.rechecking || navigation.data === null)
      return "unavailable";
    const listed = projects.projects?.find(
      (project) => project.projectSlugId === moderationProjectSlugId,
    )?.access;
    if (listed === "moderating" || navigation.data?.access === "moderating")
      return "moderating";
    if (listed) return listed;
    if (
      (navigation.isSuccess && !navigation.isFetching) ||
      (previousAdmission &&
        (!navigation.isError || isTransientReadFailure(navigation.error)))
    )
      return navigation.data?.access;
  });
  const moderatorOnly = $derived(moderationAccess === "moderating");
  const moderationSetup: boolean = $derived(
    enteredOnModeration &&
      tab === "moderation" &&
      previousAdmission !== analysis &&
      moderation.isFetchedAfterMount &&
      moderation.isSuccess &&
      moderationAccess === "managing",
  );
  const setup = resolveSection("setup");
  const query = $derived(
    tab === "moderation" ? moderation : analysisActive ? analysis : setup,
  );
  function readSection(result: typeof moderation) {
    return !result.isError || isTransientReadFailure(result.error)
      ? result.data
      : undefined;
  }
  const settingsUnavailable = $derived(
    section === "settings" &&
      (moderatorOnly ||
        moderationAccess === "unavailable" ||
        (moderationSetup &&
          setup.isFetchedAfterMount &&
          setup.data === "unavailable")),
  );
  const awaitingSettingsAccess = $derived(
    section === "settings" && !!moderationProjectSlugId && !moderationAccess,
  );
  const resolution = $derived(
    settingsUnavailable
      ? "unavailable"
      : awaitingSettingsAccess
        ? undefined
        : readSection(query),
  );
  const settingsOpen = $derived(
    !!resolution &&
      resolution !== "unavailable" &&
      (section === "settings" ||
        (section === "analysis" && hasSurveyQuestionBookmark(page.url))),
  );
  const admission = $derived.by(() => {
    if (tab !== "moderation" && resolution !== undefined) return query;
    // A failed refresh also sets isFetchedAfterMount. It cannot admit a
    // previous visit's cached Setup on a Moderation bookmark.
    if (previousAdmission) return previousAdmission;
    if (enteredOnModeration && setup.isFetchedAfterMount && setup.isSuccess)
      return setup;
  });
  // Carry the live observer, not its data: a cached editor can already have
  // edits before its refresh finishes, and later denials must still retire it.
  beforeNavigate(() => {
    previousAdmission = admission;
  });
  const management = $derived(admission && readSection(admission));
  const method = $derived(
    management && management !== "unavailable" ? management.method : undefined,
  );
  const setupByMethod = {
    gathering: PublishedGatheringSetup,
    polis: PublishedMappingSetup,
    comparisons: PublishedComparisonSetup,
    qv: PublishedQvSetup,
  };
  const projectSlugId = $derived(
    resolution && resolution !== "unavailable"
      ? resolution.projectSlugId
      : management && management !== "unavailable"
        ? management.projectSlugId
        : undefined,
  );
  const canManage = $derived(
    !!method || (moderationSetup && management !== "unavailable"),
  );
</script>

{#snippet activityTabs()}
  <nav aria-label={m.draft_preview_sections()} class={adaptivePillListClass}>
    <Button
      variant="unstyled"
      {...moderatorOnly
        ? { disabled: true }
        : { href: managementConversationHref(conversationSlugId) }}
      class={`
        ${adaptivePillLinkClass}
        disabled:cursor-not-allowed disabled:opacity-60
      `}
      aria-current={tab === "setup" ? "page" : undefined}
    >
      <span class="min-w-0">{m.draft_preview_setup()}</span>
    </Button>
    <ModerationLink {conversationSlugId} active={tab === "moderation"} />
    <Button
      variant="unstyled"
      href={moderatorOnly
        ? `${participantConversationHref({ conversationSlugId, publicSlug: navigation.data?.publicSlug })}?tab=analysis`
        : managementConversationHref(conversationSlugId, "analysis")}
      class={adaptivePillLinkClass}
      aria-current={tab === "analysis" ? "page" : undefined}
    >
      <span class="min-w-0">{m.draft_preview_analysis()}</span>
    </Button>
  </nav>
{/snippet}

<div
  class="contents"
  {@attach toolbar.register({
    projectSlugId: () => projectSlugId,
    activityTabs: () =>
      !settingsUnavailable && (canManage || moderatorOnly) && projectSlugId
        ? activityTabs
        : undefined,
  })}
>
  <div
    class="
      mx-auto w-full max-w-[1008px] min-w-0 p-3
      empty:hidden
      md:p-6
    "
  >
    <PublishedActivityReadState
      query={awaitingSettingsAccess ? navigation : query}
      available={resolution && resolution !== "unavailable"}
    />
    {#if moderationSetup}
      <PublishedActivityReadState
        query={setup}
        available={management && management !== "unavailable"}
        background={!settingsOpen}
      />
    {/if}
  </div>
  {#if resolution && resolution !== "unavailable"}
    {#if tab === "moderation"}
      {@const publicSlug = navigation.data?.publicSlug}
      {#if resolution.method === "gathering"}
        <ManagedGatheringResponses
          {conversationSlugId}
          {publicSlug}
          section="moderation"
        />
      {:else if resolution.method === "polis"}
        <ManagedMappingModeration {conversationSlugId} {publicSlug} />
      {:else}
        <ManagedComparisonModeration
          {conversationSlugId}
          {publicSlug}
          isQv={resolution.method === "qv"}
        />
      {/if}
    {:else if resolution.method === "gathering" && analysisActive}
      <ManagedGatheringResponses {conversationSlugId} section="analysis" />
    {/if}
  {/if}
  {#if method && session.userId && !moderatorOnly && !settingsUnavailable}
    {@const Setup = setupByMethod[method]}
    {@const active = resolution && resolution !== "unavailable"}
    <!-- Gathering has its own response list on Analysis. -->
    <Setup
      {scope}
      background={!active ||
        tab === "moderation" ||
        (analysisActive && method === "gathering")}
      analysisActive={!!active && analysisActive}
      {settingsOpen}
    />
  {/if}
</div>
