<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import { voteChoices } from "./vote-breakdown.js";
</script>

<ul
  aria-label={m.polis_analysis_legend()}
  class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-base"
>
  {#each voteChoices() as choice (choice.value)}
    <li class="inline-flex items-center gap-1"
      ><span aria-hidden="true" class={["size-2 rounded-full", choice.color]}
      ></span>{choice.label}</li
    >
  {/each}
</ul>
