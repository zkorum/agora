<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import EmptyState from "$ui/shared/empty-state.svelte";

  import ParticipantStatementButton from "./participant-statement-button.svelte";
  import type { ParticipantStatementControls } from "./view-types.js";

  let {
    add,
    composerTrigger = $bindable(null),
  }: {
    add: ParticipantStatementControls["add"];
    composerTrigger?: HTMLElement | null;
  } = $props();

  const action = $derived(add?.disabled ? undefined : add);
</script>

<div role="status">
  <EmptyState
    variant="completion"
    icon="polis"
    title={m.participant_voting_no_statements()}
    description={action ? m.participant_statement_placeholder() : undefined}
  >
    {#snippet actions()}
      {#if action}
        <ParticipantStatementButton
          add={action}
          class="mt-4"
          bind:composerTrigger
        />
      {/if}
    {/snippet}
  </EmptyState>
</div>
