<script lang="ts">
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import type { ProjectView } from "$ui/agora/view-types.js";
  import Metrics from "$ui/shared/metrics.svelte";

  import ParticipantProjectCredits from "./participant-project-credits.svelte";
  import { projectAttributionRoleLabels } from "./project-presentation.js";

  interface Row {
    project: ProjectView;
    credits: ParticipantProject["credits"];
    href: string;
    createdAt: string | undefined;
    weeklyParticipantCount: number | undefined;
    participated?: boolean;
  }
  let {
    rows,
    layout,
    organizationSlug,
    showWeekly = false,
  }: {
    rows: readonly Row[];
    layout: "grid" | "list";
    organizationSlug?: string;
    showWeekly?: boolean;
  } = $props();
  const roles = $derived(projectAttributionRoleLabels());
  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: "medium",
      timeZone: "UTC",
    }),
  );
  function createdMetric(createdAt: string) {
    const value = date.format(Date.parse(createdAt));
    return {
      icon: "calendar" as const,
      label: m.explore_created({ date: value }),
      value,
      datetime: createdAt,
    };
  }
</script>

<ProjectCollection
  compact
  {rows}
  {layout}
  creditLabel={m.project_create_credits()}
>
  {#snippet organization(row: Row)}
    {#if row.credits.length}
      <ParticipantProjectCredits
        credits={row.credits}
        source={{ organizationSlug, layout }}
      />
    {/if}
    {#if organizationSlug}
      {#each row.credits.filter((credit) => credit.organizationSlug === organizationSlug) as credit (credit)}
        {#if credit.role}<span
            class="rounded-md bg-sky-lightest px-2 py-1 text-xs"
            >{roles[credit.role]}</span
          >{/if}
      {/each}
    {/if}
  {/snippet}
  {#snippet details(row: Row)}
    <Metrics
      variant="inline"
      items={[
        {
          icon: "list",
          label: m.project_workspace_activity_count({
            count: formatExactAmount(row.project.conversationCount),
          }),
          value: formatAmount(row.project.conversationCount),
        },
        ...(showWeekly && row.weeklyParticipantCount !== undefined
          ? [
              {
                icon: "participants" as const,
                label: m.explore_week_count({
                  count: formatExactAmount(row.weeklyParticipantCount),
                }),
                value: formatAmount(row.weeklyParticipantCount),
              },
            ]
          : []),
        ...(row.createdAt !== undefined ? [createdMetric(row.createdAt)] : []),
      ]}
    />
    {#if row.participated}<span>{m.history_participated()}</span>{/if}
  {/snippet}
</ProjectCollection>
