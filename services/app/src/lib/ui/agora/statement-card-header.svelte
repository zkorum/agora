<script lang="ts">
  import type { Snippet } from "svelte";

  import type { StatementIdentity as Identity } from "$logic/agora/statement-identity.js";

  import StatementIdentity from "./statement-identity.svelte";

  let {
    identity,
    edited = false,
    actions,
    compactBallot = false,
  }: {
    identity: Identity;
    edited?: boolean;
    actions?: Snippet;
    compactBallot?: boolean;
  } = $props();
</script>

<header
  class={[
    "mb-3 flex min-h-10 items-center gap-3",
    compactBallot && "compact-ballot:mb-1 compact-ballot:min-h-0",
  ]}
>
  <StatementIdentity {identity} {edited} {compactBallot} />
  {#if actions}<div class="ms-auto">{@render actions()}</div>{/if}
</header>
