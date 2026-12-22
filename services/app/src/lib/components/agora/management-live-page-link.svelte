<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";

  let {
    href,
    class: className,
    iconClass,
  }: {
    href: string;
    class?: string;
    iconClass: string;
  } = $props();

  const target = $derived(newTabTarget());
</script>

<Button
  {href}
  {target}
  rel="noopener noreferrer"
  variant="quiet"
  size="control"
  class={className}
>
  <span
    class={[
      target ? "icon-[lucide--external-link]" : "icon-[lucide--eye]",
      iconClass,
    ]}
    aria-hidden="true"
  ></span>
  {m.project_workspace_view_live_page()}
</Button>
