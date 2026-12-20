<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";

  let {
    href,
    class: className,
    iconClass,
    variant = "quiet",
  }: {
    href: string;
    class?: string;
    iconClass?: string;
    variant?: "neutral" | "quiet";
  } = $props();

  const target = $derived(newTabTarget());
</script>

<Button
  {href}
  {target}
  rel="noopener noreferrer"
  {variant}
  size="control"
  class={className}
>
  {#if iconClass}
    <span
      class={[
        target ? "icon-[lucide--external-link]" : "icon-[lucide--eye]",
        iconClass,
      ]}
      aria-hidden="true"
    ></span>
  {/if}
  {m.project_workspace_view_live_page()}
</Button>
