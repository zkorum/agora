<script lang="ts">
  import { formatExactAmount } from "$logic/shared/format-amount.js";

  let {
    title,
    count,
    reasons,
  }: {
    title: string;
    count: number;
    reasons: readonly [string, ...string[]];
  } = $props();
  const heading = $props.id();
</script>

<section
  aria-labelledby={heading}
  class="grid min-w-0 gap-2 border-t border-sky-lighter pt-3 text-start"
>
  <header class="grid min-w-0 wrap-anywhere">
    <h3 id={heading} class="text-sm font-medium text-ink-base">
      {title}
    </h3>
    <p class="font-medium text-ink-dark tabular-nums">
      <bdi>{formatExactAmount(count)}</bdi>
    </p>
  </header>
  <ul class="grid list-disc gap-2 ps-5 text-sm wrap-anywhere text-ink-base">
    {#each reasons as reason (reason)}
      <li>{reason}</li>
    {/each}
  </ul>
</section>
