<script lang="ts">
  import { tick } from "svelte";

  import type { AccountDeletionBlocker } from "#lib/api/account-deletion.js";
  import * as m from "#lib/paraglide/messages.js";
  import SettingsDangerZone from "$ui/agora/settings-danger-zone.svelte";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";

  import { membersHref } from "./organization-links.js";
  import type { AccountDeletion, AccountDeletionResult } from "./view-types.js";

  let { deletion, dir }: { deletion: AccountDeletion; dir: "ltr" | "rtl" } =
    $props();
  let open = $state(false);
  let typedToken = $state("");
  let composing = $state(false);
  let busy = $state(false);
  type Step =
    | { kind: "confirm" | "reviewing" | "unavailable" | "active" }
    | { kind: "blocked"; organizations: readonly AccountDeletionBlocker[] };
  let step = $state.raw<Step>({ kind: "confirm" });
  const token = $derived(m.account_deletion_token());
  const canConfirm = $derived(
    !busy &&
      step.kind === "confirm" &&
      !composing &&
      typedToken.normalize() === token.normalize(),
  );
  const triggerId = $props.id();
  const formId = `${triggerId}-form`;
  const inputId = `${triggerId}-token`;
  const statusId = `${triggerId}-status`;

  function resetConfirmation() {
    typedToken = "";
    composing = false;
  }

  function close() {
    if (busy) return;
    resetConfirmation();
    open = false;
  }

  function focusStep() {
    document
      .getElementById(step.kind === "confirm" ? inputId : statusId)
      ?.focus({ preventScroll: true });
  }

  async function review() {
    if (busy) return;
    busy = true;
    step = { kind: "reviewing" };
    try {
      const organizations = await deletion.review();
      step = organizations.length
        ? { kind: "blocked", organizations }
        : { kind: "confirm" };
    } catch {
      step = { kind: "unavailable" };
    } finally {
      busy = false;
    }
    await tick();
    focusStep();
  }

  function openDeletion() {
    open = true;
    void review();
  }

  async function showResult(result: AccountDeletionResult) {
    if (result.kind === "deleted") {
      close();
      return;
    }
    step = result;
    await tick();
    focusStep();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!open || !canConfirm) return;
    busy = true;
    const result = await deletion.confirm();
    busy = false;
    resetConfirmation();
    await showResult(result);
  }
</script>

{#if deletion.kind === "guest"}
  <SettingsDangerZone>
    <Button
      type="button"
      id={triggerId}
      variant="danger"
      size="control"
      onclick={openDeletion}>{m.settings_delete_account()}</Button
    >
  </SettingsDangerZone>
{:else}
  <Button
    type="button"
    id={triggerId}
    variant="unstyled"
    class="
      flex min-h-11 w-full cursor-pointer items-center justify-center gap-2
      rounded-lg px-4 py-2 text-center text-sm font-medium wrap-anywhere
      text-red-darkest
      hover:bg-red-lightest
      focus-visible:outline-2 focus-visible:outline-offset-2
      focus-visible:outline-primary-base
    "
    onclick={openDeletion}
  >
    <span class="icon-[lucide--trash-2] size-4 shrink-0" aria-hidden="true"
    ></span>
    {m.settings_delete_account()}
  </Button>
{/if}

<Dialog
  internal
  reopen={openDeletion}
  bind:open={
    () => open,
    (next) => {
      if (!next) close();
    }
  }
  {dir}
  headingRole="confirmation"
  title={m.account_deletion_confirm_title()}
  description={m.account_deletion_confirm()}
  closeLabel={m.workspace_dialog_close()}
  closeDisabled={busy}
  contentProps={{
    escapeKeydownBehavior: busy ? "ignore" : "close",
    interactOutsideBehavior: busy ? "ignore" : "close",
    onOpenAutoFocus(event: Event) {
      event.preventDefault();
      focusStep();
    },
    onCloseAutoFocus(event: Event) {
      const target = document.getElementById(triggerId);
      if (target) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if step.kind === "confirm"}
    <form id={formId} onsubmit={submit}>
      <Field
        label={m.account_deletion_type_token({ token })}
        bind:value={typedToken}
        readonly={busy}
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
  {:else if step.kind === "blocked"}
    <ul id={statusId} tabindex="-1" class="grid gap-3">
      {#each step.organizations as organization (organization.organizationSlugId)}
        {@const blockerId = `${triggerId}-${organization.organizationSlugId}`}
        <li class="grid justify-items-start gap-2">
          <p id={blockerId} class="text-sm text-red-darkest"
            >{m.account_deletion_blocked({
              organization: organization.name,
            })}</p
          >
          <Button
            href={membersHref(organization.organizationSlugId)}
            aria-describedby={blockerId}
            variant="neutral"
            size="control">{m.org_members()}</Button
          >
        </li>
      {/each}
    </ul>
  {:else}
    <p id={statusId} tabindex="-1" class="text-sm">
      {#if step.kind === "reviewing"}
        {m.auth_session_checking()}
      {:else if step.kind === "active"}
        {m.workspace_delete_review_again()}
      {:else}
        {m.account_deletion_unavailable()}
      {/if}
    </p>
  {/if}
  {#snippet footer()}
    <div class="flex w-full flex-wrap justify-end gap-2">
      {#if step.kind === "confirm"}
        <ConfirmationActions
          form={formId}
          cancelLabel={m.project_create_cancel()}
          cancelDisabled={busy}
          confirmLabel={m.settings_delete_account()}
          confirmDisabled={!canConfirm}
          oncancel={close}
        />
      {:else}
        <Button variant="neutral" size="control" disabled={busy} onclick={close}
          >{m.project_create_cancel()}</Button
        >
        {#if step.kind !== "reviewing"}
          <Button variant="solid" size="control" onclick={review}
            >{m.org_check_again()}</Button
          >
        {/if}
      {/if}
    </div>
  {/snippet}
</Dialog>
