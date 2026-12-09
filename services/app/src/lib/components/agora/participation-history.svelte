<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { exploreHref, historyHref } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import ParticipantProjectCollection from "./participant-project-collection.svelte";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import ParticipationHistoryActivities from "./participation-history-activities.svelte";
  import { participationHistoryRows } from "./participation-history-rows.js";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const context = getWorkspaceProjects();
  const title = $derived(m.history_title());
  const workspace = context.projects;
  const history = $derived(context.participationHistory);
  const tab = $derived(
    page.url.searchParams.get("tab") === "projects" ? "projects" : "activities",
  );
  let query = $state("");
  let searchInput = $state<HTMLInputElement | null>(null);
  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }),
  );
  const layouts = {
    activities: createCollectionLayout("history-activities"),
    projects: createCollectionLayout("history-projects"),
  };
  const layout = $derived(layouts[tab]);
  const rows = $derived(
    participationHistoryRows({ workspace, entries: history.entries }),
  );
  const tabs = $derived([
    {
      value: "activities",
      label: m.project_create_conversations(),
      count: formatAmount(rows.activities.length),
    },
    {
      value: "projects",
      label: m.app_nav_projects(),
      count: formatAmount(rows.projects.length),
    },
  ] as const);
  const filters = $derived([
    { value: "all", label: m.resources_filter_all() },
    { value: "visited", label: m.history_visited() },
    { value: "participated", label: m.history_participated() },
  ] as const);
  let filter = $state<(typeof filters)[number]["value"]>("all");
  const needle = $derived(
    query.trim().normalize().toLocaleLowerCase(getLocale()),
  );
  function matches(text: string) {
    return text.normalize().toLocaleLowerCase(getLocale()).includes(needle);
  }
  function participationMatches(participated: boolean) {
    return (
      filter === "all" || filter === (participated ? "participated" : "visited")
    );
  }
  const activities = $derived(
    rows.activities
      .filter(
        (row) =>
          participationMatches(row.participated) &&
          (matches(row.title) ||
            matches(row.projectTitle) ||
            matches(row.description)),
      )
      .sort((a, b) => b.visitedAt - a.visitedAt),
  );
  const projects = $derived(
    rows.projects
      .filter(
        (row) =>
          participationMatches(row.participated) &&
          (matches(row.title) ||
            matches(row.project.description) ||
            matches(row.project.organization)),
      )
      .sort((a, b) => b.visitedAt - a.visitedAt),
  );
  function selectTab(next: "activities" | "projects") {
    if (next === tab) return;
    void goto(historyHref() + (next === "projects" ? "?tab=projects" : ""), {
      replace: true,
      reset: false,
    });
  }
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    @container grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  <WorkspacePageHeading {title} />
  <p class="text-base text-ink-light">{m.history_intro()}</p>
  {#if workspace.status.kind !== "ready"}
    <ProjectWorkspaceStatus {workspace} />
  {:else}
    <CollectionToolbar
      label={m.history_search()}
      bind:query
      bind:searchRef={searchInput}
      bind:filter
      {filters}
      layout={layout.value}
      onlayoutchange={layout.set}
    />
    <Tabs
      value={tab}
      onValueChange={selectTab}
      {tabs}
      label={m.app_nav_history()}
      rootProps={{ dir: getTextDirection() }}
    >
      {#snippet panel(selected)}
        <div class="pt-6">
          <p role="status" class="sr-only">
            {selected === "activities"
              ? m.project_create_conversations()
              : m.app_nav_projects()}:
            {formatAmount(
              selected === "activities" ? activities.length : projects.length,
            )}
          </p>
          {#if selected === "activities" && activities.length}
            <ParticipationHistoryActivities
              rows={activities}
              layout={layout.value}
            />
          {:else if selected === "projects" && projects.length && layout.value === "grid"}
            <ParticipantProjectCollection
              rows={projects}
              layout="grid"
              showWeekly
            />
          {:else if selected === "projects" && projects.length}
            {#snippet tableVisit(row: (typeof projects)[number])}
              <div class="grid gap-1">
                <span
                  >{row.participated
                    ? m.history_participated()
                    : m.history_visited()}</span
                >
                <span class="text-sm text-ink-light"
                  >{m.history_last_visited()}:
                  <time
                    class="whitespace-nowrap"
                    datetime={new Date(row.visitedAt).toISOString()}
                    >{date.format(row.visitedAt)}</time
                  >
                </span>
              </div>
            {/snippet}
            <ProjectCollection
              rows={projects}
              layout="list"
              creditLabel={m.project_create_credits()}
              listColumn={{
                label: m.history_participation(),
                content: tableVisit,
              }}
            >
              {#snippet organization(row: (typeof projects)[number])}
                <ParticipantProjectCredits
                  credits={row.credits}
                  source={{ layout: "list" }}
                />
              {/snippet}
            </ProjectCollection>
          {:else}
            <EmptyState
              title={selected === "activities"
                ? m.history_no_activities()
                : m.history_no_projects()}
              description={needle || filter !== "all"
                ? m.history_no_matches()
                : m.history_empty()}
            >
              {#snippet actions()}
                {#if needle || filter !== "all"}
                  <Button
                    variant="neutral"
                    size="control"
                    onclick={() => {
                      query = "";
                      filter = "all";
                      searchInput?.focus();
                    }}>{m.history_clear()}</Button
                  >
                {:else if workspace.hasMockControls}
                  <Button variant="neutral" size="control" href={exploreHref()}
                    >{m.app_nav_explore()}</Button
                  >
                {/if}
              {/snippet}
            </EmptyState>
          {/if}
        </div>
      {/snippet}
    </Tabs>
  {/if}
</div>
