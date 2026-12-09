<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Chip from "$ui/shared/chip.svelte";
</script>

<Chip variant="tinted">
  <span class="icon-[lucide--link-2] size-4 shrink-0" aria-hidden="true"></span>
  {m.linked_statement_origin()}
</Chip>
