<script lang="ts">
  import { tick } from "svelte";

  import { navigating, page } from "$app/state";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  let {
    hrefs,
    failure,
    pagingFailure,
    busy,
    loadingMore = false,
    interactive,
    refresh,
    loadMore,
    auto = true,
  }: {
    hrefs: string[];
    failure?: string;
    pagingFailure?: string;
    busy: boolean;
    loadingMore?: boolean;
    interactive: boolean;
    refresh: () => Promise<{ isError: boolean }>;
    loadMore?: () => Promise<{ isError: boolean }>;
    auto?: boolean;
  } = $props();

  let manual = $state<{ failure?: string }>();
  const message = $derived(failure ?? manual?.failure);
  const loading = $derived(busy || !!manual);
  const controlsId = $props.id();

  async function load() {
    const request = failure ? refresh : loadMore;
    if (!request || loading) return;
    const button = document.activeElement;
    const controls = document.getElementById(controlsId);
    const section = controls?.closest<HTMLElement>("[data-explore-results]");
    const origin = (page.shallow?.url ?? page.url).href;
    const before = new Set(failure ? [] : hrefs);
    manual = { failure };
    try {
      const result = await request();
      if (result.isError) return;
      await tick();
      if (
        !section?.isConnected ||
        !controls?.contains(button) ||
        navigating.to ||
        (page.shallow?.url ?? page.url).href !== origin ||
        document.activeElement !== button
      )
        return;
      const href = hrefs.find((value) => !before.has(value));
      const link = href
        ? section.querySelector<HTMLAnchorElement>(
            `a[href="${CSS.escape(href)}"]`,
          )
        : undefined;
      (link ?? section).focus();
    } finally {
      manual = undefined;
    }
  }
</script>

{#if message !== undefined || (interactive && (loadMore ?? manual))}
  <div class="contents" id={controlsId}>
    {#if message}
      <ReadRetry
        {message}
        {loading}
        disabled={!interactive}
        retry={() => void load()}
      />
    {:else}
      {#if pagingFailure}
        <p role="status">{pagingFailure}</p>
      {/if}
      <InfiniteScroll
        more
        busy={loading}
        loadingMore={loadingMore || !!manual}
        failed={!!pagingFailure}
        auto={auto && !navigating.to}
        loadMore={() => void loadMore?.()}
        onmanual={() => void load()}
      />
    {/if}
  </div>
{/if}
