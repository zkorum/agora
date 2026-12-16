<script lang="ts">
  import { onMount, untrack } from "svelte";

  import Spinner from "./spinner.svelte";

  let { label, delayMs = 0 }: { label: string; delayMs?: number } = $props();
  const initialDelay = untrack(() => delayMs);
  let visible = $state(initialDelay <= 0);

  onMount(() => {
    if (visible) return;
    const timer = setTimeout(() => {
      visible = true;
    }, initialDelay);
    return () => {
      clearTimeout(timer);
    };
  });
</script>

{#if visible}
  <div
    role="status"
    class="
      flex min-w-0 items-center gap-2 text-sm wrap-anywhere text-ink-light
    "
  >
    <Spinner />
    {label}
  </div>
{/if}
