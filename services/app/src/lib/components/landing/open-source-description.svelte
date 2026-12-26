<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { newTabTarget } from "$ui/shared/link-target.js";
</script>

{#each m.landing_civic_trust_open_description.parts() as part, index (index)}
  {#if part.type === "text"}
    {part.value}
  {:else if part.type === "markup-standalone" && part.name === "source"}
    <a
      href="https://github.com/zkorum/agora"
      target={newTabTarget()}
      rel="noopener noreferrer"
      class="text-primary-dark underline underline-offset-2"
      >{m.landing_civic_trust_open_link()}</a
    >
  {/if}
{/each}
