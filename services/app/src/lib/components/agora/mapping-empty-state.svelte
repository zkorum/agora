<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Icon from "$ui/shared/icon.svelte";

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
        <Button
          variant="solid"
          size="control"
          class="mt-4 min-h-11 max-w-full"
          aria-haspopup="dialog"
          data-resume-statement={action.resume ? "" : undefined}
          bind:ref={composerTrigger}
          loading={action.busy}
          onclick={(
            event: MouseEvent & { currentTarget: HTMLButtonElement },
          ) => {
            action.open(event.currentTarget);
          }}
        >
          {#if !action.busy}<Icon name="plus" size={16} />{/if}
          <span class="min-w-0 wrap-anywhere whitespace-normal">
            {action.resume
              ? m.participant_statement_draft_resume()
              : m.participant_statement_add()}
          </span>
        </Button>
      {/if}
    {/snippet}
  </EmptyState>
</div>
