<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import ContextualHelpButton from "$ui/shared/contextual-help-button.svelte";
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
  const label = $derived(
    m.project_survey_privacy_label({
      maxHiddenResponses: formatExactAmount(
        PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD - 1,
      ),
    }),
  );
  const showLock = $derived(enabled && !disabled);
  let helpOpen = $state(false);
  let confirming = $state(false);

  function requestChange(next: boolean) {
    if (disabled) return;
    if (next) confirming = true;
    else enabled = false;
  }
</script>

<div
  class="@container/contextual-help grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2"
>
  <CheckboxField
    {id}
    {label}
    aria-describedby={showLock ? `${id}-lock ${id}-help` : `${id}-help`}
    {disabled}
    bind:checked={() => enabled, requestChange}
  />
  <ContextualHelpButton
    type="button"
    topic={label}
    class="peer disabled:hidden"
    aria-expanded={helpOpen}
    aria-controls={`${id}-help`}
    onclick={() => (helpOpen = !helpOpen)}
  />
  {#if showLock}
    <p id={`${id}-lock`} class="col-span-full text-sm text-ink-light">
      {m.project_survey_privacy_lock()}
    </p>
  {/if}
  <p
    id={`${id}-help`}
    class={[
      "col-span-full text-sm text-ink-light peer-disabled:block",
      !helpOpen && "hidden",
    ]}
  >
    {m.project_survey_privacy_help()}
  </p>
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
