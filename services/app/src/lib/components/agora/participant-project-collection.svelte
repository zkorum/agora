<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import Metrics from "$ui/shared/metrics.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import AbuseMenu from "./abuse-menu.svelte";
  import type { exploreProjectRows } from "./explore-project-rows.js";
  import ParticipantProjectCredits from "./participant-project-credits.svelte";

  type Row = ReturnType<typeof exploreProjectRows>[number];
  let {
    rows,
    layout,
    showWeekly,
    reading,
  }: {
    rows: readonly Row[];
    layout: "grid" | "list";
    showWeekly: boolean;
    reading: Snippet<[Row, CollectionTextSnippet]>;
  } = $props();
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
  {reading}
  creditLabel={m.project_create_credits()}
>
  {#snippet organization(row: Row)}
    <ParticipantProjectCredits
      credits={row.credits}
      source="public-card"
      reportProject={{
        projectAddress: row.project.id,
        sourceVersion: row.sourceVersion,
      }}
    />
  {/snippet}
  {#snippet details(row: Row)}
    <div class="float-end">
      <AbuseMenu
        target={{
          kind: "project",
          projectAddress: row.project.id,
          sourceVersion: row.sourceVersion,
          field: "other",
        }}
        displayedText={[row.project.title, row.project.description].join("\n")}
      />
    </div>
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
        createdMetric(row.createdAt),
      ]}
    />
  {/snippet}
</ProjectCollection>
