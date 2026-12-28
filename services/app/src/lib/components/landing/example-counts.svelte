<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import type { ExampleSource } from "./example-source.js";

  let { source }: { source: ExampleSource } = $props();
  const importCounts = () => import("./live-example-counts.svelte");
  let countsModule = $state.raw<ReturnType<typeof importCounts>>();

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

{#snippet pending()}
  <Skeleton
    class="
      hidden h-5 w-64 max-w-full
      [@media(scripting:enabled)]:block
    "
  />
{/snippet}

{#snippet failure(loading: boolean, retry: () => void)}
  <div class="relative z-10">
    <ReadRetry
      message={"projectAddress" in source
        ? m.project_load_error()
        : m.participant_conversation_load_error()}
      {loading}
      {retry}
    />
  </div>
{/snippet}

<div class="text-sm font-semibold" {@attach loadNearViewport}>
  {#if countsModule}
    {#await countsModule}
      {@render pending()}
    {:then { default: LiveCounts }}
      {#key source}
        <LiveCounts {source} {pending} {failure} />
      {/key}
    {:catch}
      {@render failure(false, loadCounts)}
    {/await}
  {:else}
    {@render pending()}
  {/if}
</div>
