<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import type { EmailUpdateInput } from "$logic/agora/email-update.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";

  import { emailUpdateActivityFromConversation } from "./email-update-activity.js";
  import EmailUpdateComposer from "./email-update-composer.svelte";
  import EmailUpdateHistory from "./email-update-history.svelte";
  import {
    emailUpdateWorkspaceHref,
    isPreviousEmailUpdatePage,
    readEmailUpdateRoute,
  } from "./email-update-navigation.js";
  import { isSameTabClick } from "./organization-navigation.js";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { projectSlug, view }: { projectSlug: string; view: string | undefined } =
    $props();
  const context = getWorkspaceProjects();
  const workspace = context.projects;
  const project = $derived(
    workspace.projects.find((item) => item.projectSlug === projectSlug),
  );
  const activities = $derived(
    workspace
      .getCreatedConversations(projectSlug)
      .map(emailUpdateActivityFromConversation),
  );
  const route = $derived(
    readEmailUpdateRoute({
      projectSlug,
      searchParams: page.url.searchParams,
      activities,
      view,
    }),
  );
  const scope = $derived(route.scope);
  const initialActivityId = $derived(
    route.origin === "activity" ? route.source.activityId : undefined,
  );
  const fixedActivity = $derived(
    scope.activityId === undefined
      ? undefined
      : activities.find(({ id }) => id === scope.activityId),
  );
  // Sending finishes the draft. History returns to the outside origin, not to
  // a composer that has already been submitted.
  const sentHref = $derived(emailUpdateWorkspaceHref({ route }));
  const tabs = $derived([
    {
      label: m.email_update_create(),
      href:
        view === "new"
          ? page.url.href
          : emailUpdateWorkspaceHref({
              route,
              view: "new",
              via: route.via ? undefined : "sent",
            }),
      active: view === "new",
    },
    {
      label: m.email_update_sent(),
      href:
        view !== "new"
          ? page.url.href
          : emailUpdateWorkspaceHref({
              route,
              via: route.via ? undefined : "create",
            }),
      active: view !== "new",
    },
  ]);
  const records = $derived.by(() => {
    if (
      view === "new" ||
      workspace.status.kind !== "ready" ||
      !project ||
      route.origin === "invalid"
    )
      return [];
    const history = context.emailUpdateHistory.forProject(projectSlug);
    return fixedActivity
      ? history.records.filter((row) =>
          row.activities.some(({ id }) => id === fixedActivity.id),
        )
      : history.records;
  });
  const record = $derived(
    view === undefined ? undefined : records.find(({ id }) => id === view),
  );
  const title = $derived(
    view === "new" ? m.email_update_create() : m.email_update_sent(),
  );
  const recordPreview = $derived.by(() => {
    const owner = context.emailUpdateHistory;
    const slug = projectSlug;
    const activityId = scope.activityId;
    const initial = initialActivityId;
    return (input: EmailUpdateInput) => {
      if (
        owner !== context.emailUpdateHistory ||
        slug !== projectSlug ||
        !project ||
        workspace.status.kind !== "ready" ||
        route.origin === "invalid" ||
        scope.activityId !== activityId ||
        initial !== initialActivityId ||
        view !== "new"
      )
        throw new Error("Email update workspace changed");
      const requestedIds = new Set(input.activityIds);
      const selected = activities.filter(({ id }) => requestedIds.has(id));
      if (
        !selected.length ||
        selected.length !== input.activityIds.length ||
        (activityId !== undefined &&
          (selected.length !== 1 || selected[0].id !== activityId))
      )
        throw new Error("Email update activities changed");
      owner.forProject(slug).record({
        subject: input.subject,
        body: input.body,
        activities: selected.map(({ id, title }) => ({ id, title })),
      });
    };
  });
  function detailHref(id: string) {
    return emailUpdateWorkspaceHref({ route, view: id, via: route.via });
  }
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-[1008px] min-w-0 gap-6 px-[clamp(16px,3vw,24px)]
    pt-6 pb-12
  "
>
  <header class="grid min-w-0 gap-1 border-b border-sky-lighter pb-4">
    <WorkspacePageHeading title={record?.subject ?? title} />
    {#if workspace.status.kind === "ready" && project && route.origin !== "invalid"}
      <p class="text-sm font-semibold wrap-anywhere text-ink-light">
        <bdi>{project.projectTitle}</bdi>{#if fixedActivity}
          · <bdi>{fixedActivity.title}</bdi>{/if}
      </p>
    {/if}
  </header>
  {#if workspace.status.kind !== "ready"}
    <ProjectWorkspaceStatus {workspace} />
  {:else if !project || route.origin === "invalid"}
    <p role="status"
      >{!project
        ? m.project_create_not_found()
        : m.email_update_workspace_scope_missing()}</p
    >
  {:else}
    {#if view === undefined || view === "new"}
      <nav aria-label={m.email_update_section()} class="flex flex-wrap gap-2">
        {#each tabs as tab (tab.href)}
          <Button
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            variant={tab.active ? "tinted-outline" : "quiet"}
            onclick={(event: MouseEvent) => {
              if (!isSameTabClick(event)) return;
              if (tab.active) event.preventDefault();
              else if (isPreviousEmailUpdatePage(tab.href)) {
                event.preventDefault();
                window.history.back();
              }
            }}
            size="control">{tab.label}</Button
          >
        {/each}
      </nav>
    {/if}
    {#key context.participantSession}
      {#key JSON.stringify( [projectSlug, scope.activityId, initialActivityId, view] )}
        {#if view === "new"}
          <EmailUpdateComposer
            {project}
            {activities}
            {fixedActivity}
            {initialActivityId}
            {sentHref}
            onrecord={recordPreview}
          />
        {:else}
          <EmailUpdateHistory {record} {records} {view} {detailHref} />
        {/if}
      {/key}
    {/key}
  {/if}
</div>
