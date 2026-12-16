<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";

  import { participantProjectPageOptions } from "#lib/api/participant-project-page.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import CollectionReading from "./collection-reading.svelte";

  let {
    projectAddress,
    client,
    visible,
    userId,
    locale,
    title,
    readScope,
    renderText,
  }: {
    projectAddress: string;
    visible: boolean;
    client: NonNullable<
      Parameters<typeof participantProjectPageOptions>[0]["client"]
    >;
    userId: string | undefined;
    locale: Locale;
    title: string;
    readScope: string;
    renderText: CollectionTextSnippet;
  } = $props();
  const query = createInfiniteQuery(() => ({
    ...participantProjectPageOptions({
      client,
      projectAddress,
      locale,
      userId,
      search: "",
    }),
    staleTime: 0,
    enabled: visible,
  }));
  const first = $derived(query.data?.pages[0]);
  const refresh = () => query.refetch({ cancelRefetch: false });
  const project = $derived(
    query.isFetchedAfterMount && query.isSuccess && first?.kind === "overview"
      ? first.data.project
      : undefined,
  );
</script>

<CollectionReading
  text={project ?? {
    title: first?.kind === "unavailable" ? m.project_create_not_found() : title,
  }}
  translation={project?.translation}
  subject={{ kind: "project", projectAddress }}
  {readScope}
  {locale}
  {refresh}
  {renderText}
/>
{#if showReadRetry(query)}
  <Button
    class="relative z-1"
    variant="quiet"
    loading={query.isFetching}
    onclick={refresh}>{m.auth_retry()}</Button
  >
{/if}
