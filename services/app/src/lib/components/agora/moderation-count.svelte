<script lang="ts">
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";

  let {
    count,
    active = false,
    label,
  }: { count: number; active?: boolean; label?: string } = $props();
  const exact = $derived(formatExactAmount(count));
  const description = $derived(label ? `${label}: ${exact}` : exact);
</script>

<span
  class="
    rounded-full bg-primary-lightest px-2 py-0.5 text-xs font-semibold
    text-primary-dark tabular-nums
  "
  title={description}
>
  <span aria-hidden="true"
    ><AnimatedAmount amount={count} exact={active} /></span
  >
  <span class="sr-only">{description}</span>
</span>
