<script lang="ts">
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    collectionGrid,
    historyActivityGrid,
    projectCardSize,
  } from "./directory-grid.js";

  let {
    layout,
    view,
  }: {
    layout: "grid" | "list";
    view: "compact-projects" | "activities" | "organizations";
  } = $props();

  const size = projectCardSize(true);
  const isProject = $derived(view === "compact-projects");
  const titles = ["w-2/3", "w-4/5", "w-1/2", "w-3/4"];
</script>

{#if layout === "list"}
  <div
    aria-hidden="true"
    class="
      @container/collection min-w-0 divide-y divide-sky-lighter overflow-hidden
      rounded-xl border border-sky-lighter bg-sky-white
    "
  >
    <div
      class="
        bg-sky-lightest px-4 py-3.5
        @max-3xl/collection:hidden
      "
    >
      <Skeleton class="w-24" />
    </div>
    {#each titles as title (title)}
      <div
        class={[
          `
            grid items-center gap-2 p-4
            @3xl/collection:py-3
          `,
          view === "organizations"
            ? "grid-cols-[2fr_1fr]"
            : `
              grid-cols-1
              @3xl/collection:grid-cols-[2fr_1fr_1fr]
            `,
        ]}
      >
        {#if isProject}
          <Skeleton
            class={`
              h-5
              ${title}
            `}
          />
          <Skeleton class="h-5 w-1/2" />
          <Skeleton class="h-5 w-1/3" />
        {:else if view === "organizations"}
          <div class="flex items-center gap-2">
            <Skeleton class="size-7 shrink-0" />
            <Skeleton class={title} />
          </div>
          <Skeleton class="w-1/3" />
        {:else}
          <div class="grid gap-2">
            <Skeleton class={title} />
            <Skeleton class="w-5/6" />
          </div>
          <Skeleton class="w-1/2" />
          <Skeleton class="w-1/3" />
        {/if}
      </div>
    {/each}
  </div>
{:else}
  <div
    aria-hidden="true"
    class={[
      view === "activities" ? historyActivityGrid : collectionGrid,
      "max-md:[&>:nth-child(n+3)]:hidden",
    ]}
  >
    {#each titles as title (title)}
      <div
        class={[
          `
            flex min-w-0 flex-col rounded-xl border border-sky-lighter
            bg-sky-white
          `,
          view === "organizations"
            ? "gap-3 p-5"
            : view === "activities"
              ? `
                gap-3 p-4
                md:min-h-64 md:p-6
              `
              : ["p-2 shadow-(--shadow-surface-subtle)", size.card],
        ]}
      >
        {#if view === "organizations"}
          <Skeleton class="size-14" />
        {:else if view === "activities"}
          <div class="flex justify-between">
            <Skeleton class="h-6 w-1/3" />
            <Skeleton class="h-6 w-1/5 rounded-full" />
          </div>
        {:else}
          <Skeleton
            class={`
              ${size.cover}
              w-full rounded-md
            `}
          />
        {/if}
        <div class={["flex flex-1 flex-col gap-3", isProject && "px-3 py-4"]}>
          {#if isProject}
            <Skeleton class="my-2 w-2/5" />
          {/if}
          <Skeleton
            class={`
              h-6
              ${title}
            `}
          />
          <div class="grid gap-1.5">
            <Skeleton class="w-full" />
            <Skeleton class="w-3/4" />
          </div>
          <div class="mt-auto border-t border-sky-lighter pt-4">
            <Skeleton class="w-1/3" />
          </div>
        </div>
      </div>
    {/each}
  </div>
{/if}
