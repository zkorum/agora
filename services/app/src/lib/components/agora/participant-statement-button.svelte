<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import WorkspaceCreateButton from "$ui/agora/workspace-create-button.svelte";

  import type { ParticipantStatementControls } from "./view-types.js";

  let {
    add,
    mobile = false,
    composerTrigger = $bindable(null),
    class: className,
  }: {
    add: NonNullable<ParticipantStatementControls["add"]>;
    mobile?: boolean;
    composerTrigger?: HTMLElement | null;
    class?: string;
  } = $props();

  const label = $derived(
    add.resume
      ? m.participant_statement_draft_resume()
      : m.participant_statement_add(),
  );
</script>

<WorkspaceCreateButton
  {label}
  mobile={mobile
    ? { label: add.resume ? label : m.authoring_statement() }
    : undefined}
  icon={add.resume ? "pencil" : "plus"}
  class={["min-h-11", className]}
  data-resume-statement={add.resume ? "" : undefined}
  bind:ref={composerTrigger}
  disabled={add.disabled}
  loading={add.busy}
  onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
    add.open(event.currentTarget);
  }}
/>
