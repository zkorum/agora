<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import ProjectUnlistedLabel from "$ui/agora/project-unlisted-label.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import { collectionSecondaryAction } from "$ui/shared/collection-secondary-action.js";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import ParticipantShareControl from "./participant-share-control.svelte";
  import type { HistoryActivityRow } from "./participation-history-rows.js";

  let {
    rows,
    layout,
  }: { rows: readonly HistoryActivityRow[]; layout: "grid" | "list" } =
    $props();
  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }),
  );
  const linkStyle =
    "rounded-sm text-start wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base";
</script>

{#snippet projectLink(row: HistoryActivityRow)}
  <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <Button
      href={row.projectHref}
      title={row.projectTitle}
      variant="unstyled"
      class={layout === "list"
        ? collectionSecondaryAction
        : [linkStyle, "inline-flex max-w-full items-center gap-1.5"]}
    >
      <Icon name="folder" size={16} />
      <bdi class={layout === "list" ? "min-w-0 wrap-anywhere" : "line-clamp-2"}
        >{row.projectTitle}</bdi
      >
    </Button>
    {#if row.projectDirectoryVisibility === "unlisted"}<ProjectUnlistedLabel
      />{/if}
  </div>
{/snippet}

{#snippet activityDate(row: HistoryActivityRow)}
  <time
    class="whitespace-nowrap"
    datetime={new Date(row.visitedAt).toISOString()}
    >{date.format(row.visitedAt)}</time
  >
{/snippet}

{#snippet metric(icon: "message" | "people", count: number, label: string)}
  <span class="inline-flex items-center gap-1">
    <Icon name={icon} size={14} />
    {formatAmount(count)}
    <span class="sr-only">{label}</span>
  </span>
{/snippet}

{#if layout === "list"}
  <CollectionTable
    label={m.project_create_conversations()}
    stackWhenNarrow
    columns={[
      { label: m.collection_activity() },
      { label: m.collection_project(), width: "w-1/4" },
      { label: m.history_participation(), width: "w-1/6" },
      { label: m.collection_status(), width: "w-1/8" },
      { label: m.history_last_visited(), width: "w-1/6" },
    ]}
  >
    {#snippet children(narrowLabel: Snippet<[string]>)}
      {#each rows as row (`${row.projectSlug}/${row.conversationId}`)}
        <tr>
          <td
            ><div class="grid min-w-0 justify-items-start gap-1">
              <CollectionPrimaryLink href={row.href}
                ><bdi class="line-clamp-2">{row.title}</bdi
                ></CollectionPrimaryLink
              >
              <ConversationBadge kind={row.kind} method={row.method} />
            </div></td
          >
          <td>{@render projectLink(row)}</td>
          <td>
            {@render narrowLabel(m.history_participation())}
            {row.participated
              ? m.history_participated()
              : m.history_visited()}</td
          >
          <td
            >{@render narrowLabel(m.collection_status())}<ConversationBadge
              status={row.status}
            /></td
          >
          <td
            >{@render narrowLabel(
              m.history_last_visited(),
            )}{@render activityDate(row)}</td
          >
        </tr>
      {/each}
    {/snippet}
  </CollectionTable>
{:else}
  <div
    class="
      grid gap-4
      @min-[54rem]:grid-cols-2
    "
  >
    {#each rows as row (`${row.projectSlug}/${row.conversationId}`)}
      <article
        class="
          relative flex min-w-0 flex-col gap-2 rounded-xl border
          border-sky-lighter bg-sky-white p-4
          md:min-h-64 md:p-6
        "
      >
        <header class="flex flex-wrap items-center justify-between gap-2">
          <ConversationBadge
            kind={row.kind}
            method={row.method}
          /><ConversationBadge status={row.status} />
        </header>
        <h2 class="text-lg font-semibold wrap-anywhere">
          <Button
            href={row.href}
            variant="unstyled"
            class="
              rounded-sm text-start
              after:absolute after:inset-0 after:rounded-xl
              hover:underline
              focus-visible:after:outline-2
              focus-visible:after:outline-primary-base
            "><bdi>{row.title}</bdi></Button
          >
        </h2>
        {#if row.description}<p
            dir="auto"
            class="line-clamp-2 text-base wrap-anywhere text-ink-base"
            >{row.description}</p
          >{/if}
        <div class="relative z-1 w-fit max-w-full text-sm text-ink-light"
          >{@render projectLink(row)}</div
        >
        <footer
          class="
            mt-auto flex flex-wrap items-center justify-between gap-2 border-t
            border-sky-lighter pt-3 text-sm text-ink-light
          "
        >
          <div class="grid gap-1">
            {#if row.metrics}
              <span class="flex flex-wrap gap-4 text-xs">
                {@render metric(
                  "message",
                  row.metrics.opinions,
                  m.prioritization_analysis_statements(),
                )}
                {@render metric(
                  "people",
                  row.metrics.participants,
                  m.authoring_participants(),
                )}
              </span>
            {/if}
            <span
              >{row.participated
                ? m.history_participated()
                : m.history_visited()} · {@render activityDate(row)}</span
            >
          </div>
          <div class="relative z-1"
            ><ParticipantShareControl
              destination={{
                projectSlug: row.projectSlug,
                conversationId: row.conversationId,
              }}
            /></div
          >
        </footer>
      </article>
    {/each}
  </div>
{/if}
