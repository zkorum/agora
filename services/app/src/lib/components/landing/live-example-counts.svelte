<script lang="ts">
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { participantProjectPageOptions } from "#lib/api/participant-project-page.js";
  import { publicPolisCountsOptions } from "#lib/api/public-polis-counts.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Icon from "$ui/shared/icon.svelte";

  import type { ExampleSource } from "./example-source.js";

  let { source }: { source: ExampleSource } = $props();

  function observe(example: ExampleSource) {
    const client = createPublicConversationPageClient(globalThis.fetch);
    if (!client) return;
    if ("projectAddress" in example) {
      const query = createInfiniteQuery(() => ({
        ...participantProjectPageOptions({
          client,
          projectAddress: example.projectAddress,
          locale: getLocale(),
          search: "",
        }),
        refetchOnWindowFocus: false,
      }));
      return { kind: "project", query } as const;
    }
    const query = createQuery(() =>
      publicPolisCountsOptions({
        client,
        conversationSlugId: example.conversationSlugId,
      }),
    );
    return { kind: "conversation", query } as const;
  }

  const observer = observe(untrack(() => source));
</script>

{#snippet metrics(count: number, label: string, votes: number)}
  {@const voteLabel = m.participant_project_votes({
    count: formatExactAmount(votes),
  })}
  <div
    class="
      flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium
      tabular-nums
    "
  >
    <span class="inline-flex items-center gap-1" title={label}>
      <Icon name="participants" size={14} />
      <span class="sr-only">{label}</span>
      <span aria-hidden="true">{formatAmount(count)}</span>
    </span>
    <span class="inline-flex items-center gap-1" title={voteLabel}>
      <Icon name="vote" size={14} />
      <span class="sr-only">{voteLabel}</span>
      <span aria-hidden="true">{formatAmount(votes)}</span>
    </span>
  </div>
{/snippet}

{#if observer}
  {@const query = observer.query}
  {@const page =
    observer.kind === "project" ? observer.query.data?.pages[0] : undefined}
  {@const counts =
    observer.kind === "conversation" ? observer.query.data : undefined}
  {#if !query.isError || isTransientReadFailure(query.error)}
    {#if page?.kind === "overview" && page.data.project.directoryVisibility === "listed"}
      {@const project = page.data.project}
      {@render metrics(
        project.participationCount,
        m.participant_project_participations({
          count: formatExactAmount(project.participationCount),
        }),
        project.voteCount,
      )}
    {:else if counts?.kind === "available"}
      {@render metrics(
        counts.participantCount,
        m.comparison_checkpoint_participants({
          count: formatExactAmount(counts.participantCount),
        }),
        counts.voteCount,
      )}
    {/if}
  {/if}
{/if}
