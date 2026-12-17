<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    label,
    loading,
    onretry,
  }: {
    label: string;
    loading: boolean;
    onretry: () => void;
  } = $props();
</script>

<Button
  data-workspace-switcher-retry=""
  size="sm"
  variant="quiet"
  class="max-md:size-10 max-md:shrink-0 max-md:px-2"
  aria-label={`${label} · ${m.project_create_retry()}`}
  title={m.project_create_retry()}
  {loading}
  onclick={onretry}
>
  {#if !loading}
    <span
      class="
        icon-[lucide--refresh-cw] size-5
        md:hidden
      "
      aria-hidden="true"
    ></span>
  {/if}
  <span class="max-md:sr-only">{m.project_create_retry()}</span>
</Button>
