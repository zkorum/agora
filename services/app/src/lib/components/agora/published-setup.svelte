<script
  lang="ts"
  generics="Setup extends { projectSlugId: string; conversationTitle: string; isClosed: boolean }"
>
  import {
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import { ApiRequestError } from "#lib/api/api-request-error.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import type { PublishedMethod } from "$logic/agora/published-activity-review.js";

  import {
    type ActivityLifecycleAction,
    getManagementToolbar,
  } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityEditor from "./published-activity-editor.svelte";
  import PublishedActivityLifecycle from "./published-activity-lifecycle.svelte";
  import PublishedActivityReadState from "./published-activity-read-state.svelte";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import type { PublishedSetupEditor } from "./published-setup-preview.js";
  import QvPluralSettings from "./qv-plural-settings.svelte";
  import ResultsVisibilitySettings from "./results-visibility-settings.svelte";

  type Result =
    Setup | "other" | "unavailable" | { kind: "other" | "unavailable" };
  let {
    query,
    queryKey,
    conversationSlugId,
    method,
    settingsOpen,
    background,
    children,
  }: {
    query: CreateQueryResult<Result>;
    queryKey: readonly unknown[];
    conversationSlugId: string;
    method: PublishedMethod;
    settingsOpen: boolean;
    background: boolean;
    children: Snippet<[PublishedSetupEditor<Setup>]>;
  } = $props();
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function getSetup(data: Result | undefined) {
    if (!data || typeof data === "string" || !("projectSlugId" in data)) return;
    if (
      "conversationSlugId" in data &&
      data.conversationSlugId !== conversationSlugId
    )
      return;
    return data;
  }
  const result = $derived(
    session.userId &&
      query.data === cache.getQueryData(queryKey) &&
      (!query.isError ||
        isTransientReadFailure(query.error) ||
        (query.error instanceof ApiRequestError &&
          query.error.failure.kind === "invalid-response"))
      ? query.data
      : undefined,
  );
  const available = $derived(getSetup(result));
  // Reviews and lifecycle checks must not join a pre-write refresh.
  async function readFresh() {
    const key = queryKey;
    const current = () => mounted && key === queryKey;
    await cache.cancelQueries({ queryKey: key, exact: true });
    if (!current()) return;
    const { data } = await query.refetch({ throwOnError: true });
    if (current()) return getSetup(data);
  }
  // A denial can invalidate the toolbar before the editor unregisters. Give
  // the retiring editor its last valid props, never an undefined Setup.
  const editors = $derived(
    available && session.userId
      ? [{ setup: available, userId: session.userId, readFresh }]
      : [],
  );
  const visibilityMethod = $derived(method === "polis" ? "mapping" : method);
</script>

<svelte:head>
  {#if available}<title>{available.conversationTitle} · Agora</title>{/if}
</svelte:head>

<section
  class={background
    ? "contents"
    : `
      mx-auto grid w-full max-w-[1008px] min-w-0 gap-3 p-3
      md:gap-6 md:p-6
    `}
>
  <PublishedActivityReadState
    {query}
    available={result === undefined ? undefined : !!available}
    {background}
  />
  {#each editors as editor (`${editor.userId}:${editor.setup.projectSlugId}`)}
    {@const { setup, userId } = editor}
    <!-- Keep edits across tabs and unreadable refreshes. A denied Setup
         read retires Settings and its review even if section access is cached. -->
    <PublishedActivityEditor
      {conversationSlugId}
      {userId}
      {method}
      {settingsOpen}
    >
      <div class={background ? "hidden" : "contents"}>
        {@render children(editor)}
      </div>
      <!-- Keep an unconfirmed close/reopen across tabs, even when Settings or
           staged changes temporarily replace Share in the header. -->
      <PublishedActivityLifecycle
        {conversationSlugId}
        title={setup.conversationTitle}
        isClosed={setup.isClosed}
        method={visibilityMethod}
        {readFresh}
      >
        {#snippet trigger(lifecycle: ActivityLifecycleAction)}
          <div
            class="contents"
            {@attach toolbar.register({
              activityShare: () => ({
                conversationSlugId,
                title: setup.conversationTitle,
                ...lifecycle,
              }),
            })}
          ></div>
        {/snippet}
      </PublishedActivityLifecycle>
      {#if settingsOpen}
        <PublishedParticipationSettings
          setupQuery={query}
          gathering={method === "gathering"}
          {conversationSlugId}
          projectSlugId={setup.projectSlugId}
          {userId}
          showMappingResultPreference={method === "polis"}
        >
          {#snippet resultsSettings()}
            <ResultsVisibilitySettings
              {conversationSlugId}
              method={visibilityMethod}
              stageForPreview
            />
            {#if method === "qv"}
              <QvPluralSettings {conversationSlugId} {userId} />
            {/if}
          {/snippet}
        </PublishedParticipationSettings>
      {/if}
    </PublishedActivityEditor>
  {/each}
</section>
