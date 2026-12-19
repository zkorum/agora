<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Chip from "$ui/shared/chip.svelte";

  import { roleLabel } from "./organization-links.js";

  let { role }: { role: keyof typeof roleLabel } = $props();
  const label = $derived(roleLabel[role]());
</script>

<Chip gradient={false} class="max-w-full wrap-anywhere">
  <span aria-hidden="true">{label}</span>
  <span class="sr-only">{m.org_your_role({ role: label })}</span>
</Chip>
