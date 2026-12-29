<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
</script>

{#each m.landing_civic_trust_open_description.parts() as part, index (index)}
  {#if part.type === "text"}
    {part.value}
  {:else if part.type === "markup-standalone" && part.name === "source"}
    <ExternalTextLink
      href="https://github.com/zkorum/agora"
      class="text-primary-dark underline underline-offset-2"
    >
      {m.landing_civic_trust_open_link()}
    </ExternalTextLink>
  {/if}
{/each}
