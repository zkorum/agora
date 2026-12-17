<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  let { id, children }: { id?: string; children: Snippet } = $props();
  const headingId = $props.id();
</script>

<section
  {id}
  tabindex="-1"
  aria-labelledby={headingId}
  class="
    grid min-w-0 justify-items-start gap-3 rounded-xl border border-red-lighter
    p-4
  "
>
  <h3 id={headingId} class="font-semibold text-red-darkest"
    >{m.account_deletion_danger_zone()}</h3
  >
  {@render children()}
</section>
