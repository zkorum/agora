<script lang="ts">
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";
  import { type Snippet, untrack } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { participantProjectPageOptions } from "#lib/api/participant-project-page.js";
  import { publicPolisCountsOptions } from "#lib/api/public-polis-counts.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";

  import type { ExampleSource } from "./example-source.js";

  let {
    source,
    pending,
    failure,
  }: {
    source: ExampleSource;
    pending: Snippet;
    failure: Snippet<[boolean, () => void]>;
  } = $props();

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

{#if observer}
  {@const query = observer.query}
  {@const page =
    observer.kind === "project" ? observer.query.data?.pages[0] : undefined}
  {@const counts =
    observer.kind === "conversation" ? observer.query.data : undefined}
  {#if !query.isError || isTransientReadFailure(query.error)}
    {#if page?.kind === "overview" && page.data.project.directoryVisibility === "listed"}
      {@const project = page.data.project}
      {m.participant_project_participations({
        count: formatExactAmount(project.participationCount),
      })} ·
      {m.participant_project_votes({
        count: formatExactAmount(project.voteCount),
      })}
    {:else if counts?.kind === "available"}
      {m.comparison_checkpoint_participants({
        count: formatExactAmount(counts.participantCount),
      })} ·
      {m.participant_project_votes({
        count: formatExactAmount(counts.voteCount),
      })}
    {/if}
  {/if}
  {#if showReadRetry(query) || page?.kind === "initial-failure"}
    {@render failure(
      query.isFetching,
      () => void query.refetch({ cancelRefetch: false }),
    )}
  {:else if query.isPending}
    {@render pending()}
  {/if}
{/if}
