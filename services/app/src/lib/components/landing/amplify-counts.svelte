<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { participantProjectPageOptions } from "#lib/api/participant-project-page.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Text from "$ui/shared/text.svelte";

  let {
    projectAddress,
    pending,
  }: {
    projectAddress: string;
    pending: Snippet;
  } = $props();

  const client = createPublicConversationPageClient(globalThis.fetch);
  const overview = createInfiniteQuery(() =>
    participantProjectPageOptions({
      client,
      projectAddress,
      locale: getLocale(),
      search: "",
    }),
  );
  const page = $derived(overview.data?.pages[0]);
  const showRetry = $derived(
    showReadRetry(overview) ||
      page?.kind === "unavailable" ||
      page?.kind === "initial-failure",
  );
</script>

{#if page?.kind === "overview"}
  {@const participations = formatExactAmount(
    page.data.project.participationCount,
  )}
  {@const votes = formatExactAmount(page.data.project.voteCount)}
  <Text size="sm" weight="semibold" class="text-primary-dark">
    {m.participant_project_participations({ count: participations })} ·
    {m.participant_project_votes({ count: votes })}
  </Text>
{:else if !showRetry}
  {@render pending()}
{/if}

{#if showRetry}
  <ReadRetry
    message={m.project_load_error()}
    loading={overview.isFetching}
    retry={() => void overview.refetch()}
  />
{/if}
