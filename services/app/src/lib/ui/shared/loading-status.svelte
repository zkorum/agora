<script lang="ts">
  import { onMount, untrack } from "svelte";

  import Spinner from "./spinner.svelte";

  let {
    label,
    delayMs = 0,
    variant = "inline",
  }: {
    label: string;
    delayMs?: number;
    variant?: "inline" | "navigation";
  } = $props();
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

{#if visible && variant === "navigation"}
  <div
    role="status"
    class="
      pointer-events-none fixed inset-x-0 top-0 z-90 h-1 gradient-primary
      motion-safe:animate-pulse
    "
  >
    <span class="sr-only">{label}</span>
  </div>
{:else if visible}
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
