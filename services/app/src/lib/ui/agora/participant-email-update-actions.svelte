<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    declineId,
    disabled = false,
    onchoose,
  }: {
    declineId?: string;
    disabled?: boolean;
    onchoose: (enabled: boolean) => void;
  } = $props();

  // Consent can replace another step in an already open dialog.
  function focusDecline(button: HTMLElement) {
    button.focus({ preventScroll: true });
  }
</script>

<Button
  id={declineId}
  variant="neutral"
  size="control"
  {disabled}
  {@attach !disabled && focusDecline}
  onclick={() => {
    onchoose(false);
  }}
>
  {m.participant_email_updates_decline()}
</Button>
<Button
  variant="solid"
  size="control"
  {disabled}
  onclick={() => {
    onchoose(true);
  }}
>
  {m.participant_email_updates_accept()}
</Button>
