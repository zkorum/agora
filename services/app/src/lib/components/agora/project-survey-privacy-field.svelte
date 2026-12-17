<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "../../../../../shared/src/shared.js";

  let {
    enabled = $bindable(),
    disabled,
    dir,
  }: {
    enabled: boolean;
    disabled: boolean;
    dir: "ltr" | "rtl";
  } = $props();

  const id = $props.id();
  let confirming = $state(false);

  function requestChange(next: boolean) {
    if (disabled) return;
    if (next) confirming = true;
    else enabled = false;
  }
</script>

<div>
  <CheckboxField
    {id}
    label={m.project_survey_privacy_label({
      maxHiddenResponses: formatExactAmount(
        PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD - 1,
      ),
    })}
    aria-describedby={`${id}-help`}
    {disabled}
    bind:checked={() => enabled, requestChange}
  />
  <div id={`${id}-help`} class="grid gap-1 text-sm text-ink-light">
    <p>{m.project_survey_privacy_help()}</p>
    {#if enabled && !disabled}
      <p>{m.project_survey_privacy_confirm()}</p>
    {/if}
  </div>
</div>
<Dialog
  internal
  reopen={() => {
    requestChange(true);
  }}
  headingRole="confirmation"
  {dir}
  title={m.project_survey_privacy_confirm_title()}
  description={m.project_survey_privacy_confirm()}
  closeLabel={m.workspace_dialog_close()}
  bind:open={confirming}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      const checkbox = document.getElementById(id);
      if (checkbox) {
        event.preventDefault();
        checkbox.focus({ preventScroll: true });
      }
    },
  }}
>
  <div class="flex flex-wrap justify-end gap-2">
    <Button
      variant="neutral"
      size="control"
      onclick={() => (confirming = false)}
    >
      {m.project_create_cancel()}
    </Button>
    <Button
      variant="solid"
      size="control"
      {disabled}
      onclick={() => {
        enabled = true;
        confirming = false;
      }}
    >
      {m.project_survey_privacy_enable()}
    </Button>
  </div>
</Dialog>
