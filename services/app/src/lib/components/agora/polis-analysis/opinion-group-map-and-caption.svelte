<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";

  import OpinionGroupMap from "./opinion-group-map.svelte";

  let {
    showStackedCaption = false,
    children,
    ...map
  }: ComponentProps<typeof OpinionGroupMap> & {
    showStackedCaption?: boolean;
    children: Snippet;
  } = $props();
</script>

<div
  class={[
    `
      grid min-w-0 items-center
      @min-[45rem]/report:grid-cols-[clamp(22rem,42%,26rem)_minmax(0,1fr)]
      @min-[45rem]/report:gap-6
    `,
    showStackedCaption && "gap-3",
  ]}
>
  <OpinionGroupMap {...map} />
  <div
    class={[
      "min-w-0 content-start gap-3",
      "@min-[45rem]/report:grid",
      showStackedCaption ? "grid" : "hidden",
    ]}
  >
    {@render children()}
  </div>
</div>
