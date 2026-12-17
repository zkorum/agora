<script lang="ts">
  import type { Snippet } from "svelte";

  import type { StatementIdentity as Identity } from "$logic/agora/statement-identity.js";

  import StatementIdentity from "./statement-identity.svelte";

  let {
    identity,
    search,
    edited = false,
    actions,
    compactBallot = false,
  }: {
    identity: Identity;
    search?: string;
    edited?: boolean;
    actions?: Snippet;
    compactBallot?: boolean;
  } = $props();
</script>

<header
  class={[
    `
      mb-3 flex min-h-10 items-center gap-3
      @max-[14rem]/statement-card:flex-wrap @max-[14rem]/statement-card:gap-y-0
    `,
    compactBallot && "compact-ballot:mb-1 compact-ballot:min-h-0",
  ]}
>
  <StatementIdentity {identity} {edited} {compactBallot} {search} />
  {#if actions}<div class="ms-auto">{@render actions()}</div>{/if}
</header>
