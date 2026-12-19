<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onMount, untrack } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { participantProjectDocumentsOptions } from "#lib/api/participant-project-documents.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchForm from "$ui/shared/search-form.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ProjectDocumentVersion from "./project-document-version.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    publicClient,
    userId,
    projectAddress,
    expectedIdentity,
    locale,
    documentCount,
    open,
    signal: openingSignal,
    onunavailable,
  }: {
    publicClient: Client | undefined;
    userId: string | undefined;
    projectAddress: string;
    expectedIdentity: string;
    locale: Locale;
    documentCount: number;
    open: boolean;
    signal: AbortSignal;
    onunavailable: () => void;
  } = $props();

  // The keyed list and its rows must keep their own signal through teardown.
  const signal = untrack(() => openingSignal);
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const searchable = $derived(documentCount > 8);
  let input = $state("");
  let search = $state("");
  const options = $derived(
    participantProjectDocumentsOptions({
      client: userId ? session.client : publicClient,
      userId,
      projectAddress,
      expectedIdentity,
      locale,
      search: searchable ? search : "",
    }),
  );
  const query = createInfiniteQuery(() => ({
    ...options,
    enabled: open,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  }));
  const showRetry = $derived(showReadRetry(query));
  const projectSlug = $derived(query.data?.pages[0]?.projectSlug);
  const documents = $derived(
    query.data?.pages.flatMap((page) => page.documents) ?? [],
  );
  onMount(() => {
    function cancel() {
      void cache.cancelQueries(
        { queryKey: options.queryKey, exact: true },
        { silent: true },
      );
    }
    signal.addEventListener("abort", cancel);
    return () => {
      signal.removeEventListener("abort", cancel);
    };
  });

  function handleError({ error, signed }: { error: unknown; signed: boolean }) {
    if (signal.aborted) return;
    if (signed) session.reportSessionError(error);
    if (
      error instanceof SessionChangedError ||
      hasHttpStatus(error, [401, 403, 404, 409, 410])
    ) {
      // A rejected version or continuation invalidates the whole open list.
      onunavailable();
      cache.removeQueries({ queryKey: options.queryKey, exact: true });
      if (hasHttpStatus(error, [404, 409, 410])) {
        void cache.invalidateQueries({
          queryKey: ["participant-project-page", projectAddress],
        });
      }
    }
  }

  function reportReadError() {
    if (query.error) handleError({ error: query.error, signed: !!userId });
  }
  $effect(reportReadError);
</script>

<div
  class="
    @container grid min-w-0 grid-cols-1 gap-4
    @max-[15rem]:[&>form]:flex-wrap
  "
>
  {#if searchable}
    <SearchForm
      label={m.project_documents_search()}
      maxlength={200}
      bind:value={input}
      onsubmit={() => (search = input.trim())}
    />
  {/if}
  {#if query.isPending && !showRetry}
    <p class="sr-only" role="status">{m.project_document_loading()}</p>
    {#each [1, 2, 3, 4, 5].slice(0, documentCount) as row (row)}
      <div class="grid gap-2 border-b border-sky-lighter pb-4">
        <Skeleton class="h-5 w-2/3" />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <Skeleton class="w-24" />
          <div class="flex flex-wrap gap-2">
            <Skeleton class="h-11 w-24" />
            <Skeleton class="h-11 w-28" />
          </div>
        </div>
      </div>
    {/each}
  {:else if projectSlug && !documents.length && !showRetry}
    <p role="status" class="text-ink-light">{m.project_documents_empty()}</p>
  {/if}
  {#if projectSlug}
    {#each documents as item (`${item.documentId}:${item.languageCode}`)}
      {@const { participant, owner } = item.versions}
      <article
        class="grid min-w-0 grid-cols-1 gap-2 border-b border-sky-lighter pb-4"
      >
        <h3
          dir="auto"
          class="font-semibold wrap-anywhere"
          lang={item.languageCode}
        >
          {item.name}
        </h3>
        {#each owner ? [participant, owner] : [participant] as version (`${projectSlug}:${version.audience}:${version.contentType}:${version.byteSize}`)}
          <ProjectDocumentVersion
            {item}
            {version}
            {projectSlug}
            {locale}
            {signal}
            client={version.audience === "owner"
              ? session.client
              : publicClient}
            onerror={handleError}
          />
        {/each}
      </article>
    {/each}
  {/if}
  {#if showRetry}
    <p role="alert">{m.project_documents_failed()}</p>
  {/if}
  <InfiniteScroll
    auto={open}
    more={query.hasNextPage}
    busy={query.isFetching}
    loadingMore={query.isFetchingNextPage}
    failed={showRetry}
    loadMore={() => {
      if (signal.aborted) return;
      if (query.isError && !query.isFetchNextPageError) void query.refetch();
      else void query.fetchNextPage();
    }}
  />
</div>
