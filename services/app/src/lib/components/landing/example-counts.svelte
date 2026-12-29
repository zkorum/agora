<script lang="ts">
  import type { ExampleSource } from "./example-source.js";

  let { source }: { source: ExampleSource } = $props();
  let countsModule = $state.raw<ReturnType<typeof importCounts>>();

  async function importCounts() {
    try {
      return (await import("./live-example-counts.svelte")).default;
    } catch {
      return undefined;
    }
  }

  function loadCounts() {
    countsModule = importCounts();
  }

  function loadNearViewport(element: HTMLElement) {
    if (typeof IntersectionObserver !== "function") {
      loadCounts();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadCounts();
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }
</script>

{#if countsModule}
  {#await countsModule then LiveCounts}
    {#if LiveCounts}
      {#key source}
        <LiveCounts {source} />
      {/key}
    {/if}
  {/await}
{:else}
  <span class="absolute size-px" aria-hidden="true" {@attach loadNearViewport}
  ></span>
{/if}
