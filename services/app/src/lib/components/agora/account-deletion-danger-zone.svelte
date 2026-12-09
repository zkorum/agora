<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import SettingsDangerZone from "$ui/agora/settings-danger-zone.svelte";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";

  import type {
    AccountDeletion,
    PreviewDeletionRefusal,
  } from "./view-types.js";

  let { deletion, dir }: { deletion: AccountDeletion; dir: "ltr" | "rtl" } =
    $props();
  let open = $state(false);
  let typedToken = $state("");
  let composing = $state(false);
  const token = $derived(m.account_deletion_token());
  const canConfirm = $derived(
    !composing && typedToken.normalize() === token.normalize(),
  );
  const confirmDeletion = $derived(
    deletion.kind === "preview" ? deletion.confirm : undefined,
  );
  let refusal = $state.raw<PreviewDeletionRefusal>();
  const triggerId = $props.id();
  const formId = `${triggerId}-form`;
  const inputId = `${triggerId}-token`;

  function setOpen(next: boolean) {
    typedToken = "";
    composing = false;
    if (next) refusal = undefined;
    open = next;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!open || !confirmDeletion || !canConfirm) return;
    setOpen(false);
    refusal = confirmDeletion();
  }
</script>

<SettingsDangerZone>
  {#if !confirmDeletion}<p class="text-sm text-ink-light"
      >{m.account_deletion_unavailable()}</p
    >{/if}
  <Button
    type="button"
    id={triggerId}
    variant="danger"
    size="control"
    disabled={!confirmDeletion}
    onclick={() => {
      setOpen(true);
    }}>{m.settings_delete_account()}</Button
  >
  {#if refusal}
    <p role="alert" class="text-sm text-red-darkest"
      >{m.account_deletion_blocked({ organization: refusal.organization })}</p
    >
    <Button href={refusal.membersHref} variant="neutral" size="control"
      >{m.org_members()}</Button
    >
  {/if}
</SettingsDangerZone>

{#if confirmDeletion}
  <Dialog
    bind:open={() => open, setOpen}
    {dir}
    headingRole="confirmation"
    title={m.account_deletion_confirm_title()}
    description={m.account_deletion_confirm()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onOpenAutoFocus(event: Event) {
        const input = document.getElementById(inputId);
        if (input) {
          event.preventDefault();
          input.focus({ preventScroll: true });
        }
      },
      onCloseAutoFocus(event: Event) {
        const trigger = document.getElementById(triggerId);
        if (trigger) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      },
    }}
  >
    <form id={formId} onsubmit={submit}>
      <Field
        label={m.account_deletion_type_token({ token })}
        bind:value={typedToken}
        inputProps={{
          id: inputId,
          autocomplete: "off",
          autocapitalize: "none",
          spellcheck: false,
          oncompositionstart: () => (composing = true),
          oncompositionend: () => (composing = false),
        }}
      />
    </form>
    {#snippet footer()}
      <div class="flex w-full flex-wrap justify-end gap-2">
        <ConfirmationActions
          form={formId}
          cancelLabel={m.project_create_cancel()}
          confirmLabel={m.settings_delete_account()}
          confirmDisabled={!canConfirm}
          oncancel={() => {
            setOpen(false);
          }}
        />
      </div>
    {/snippet}
  </Dialog>
{/if}
