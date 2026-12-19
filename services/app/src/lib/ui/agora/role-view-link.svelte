<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import type { OrganizationRole } from "../../../../../shared/src/organizationAccess.js";

  let { href, view }: { href: string; view: OrganizationRole } = $props();

  const labels = {
    admin: m.workspace_admin_view,
    manager: m.workspace_manager_view,
    moderator: m.workspace_moderator_view,
  };
</script>

<Button
  {href}
  size="control"
  variant="quiet"
  class="
    max-w-full
    [&&]:gap-1.5 [&&]:px-2 [&&]:text-ink-light
  "
>
  <span
    class="icon-[lucide--sliders-horizontal] size-4 shrink-0"
    aria-hidden="true"
  ></span>
  <span class="text-xs wrap-anywhere whitespace-normal">{labels[view]()}</span>
</Button>
