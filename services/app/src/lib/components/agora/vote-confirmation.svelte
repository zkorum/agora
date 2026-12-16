<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  let {
    open,
    title,
    description,
    children,
    busy = false,
    failed = false,
    uncertain = false,
    oncancel,
    onconfirm,
    onclosefocus,
  }: {
    open: boolean;
    title: string;
    description?: string;
    children?: Snippet;
    busy?: boolean;
    failed?: boolean;
    uncertain?: boolean;
    oncancel: () => void;
    onconfirm: () => void;
    onclosefocus?: (event: Event) => void;
  } = $props();
</script>

<Dialog
  variant="participant-action"
  headingRole="confirmation"
  bind:open={
    () => open,
    (next) => {
      if (!next && !busy) oncancel();
    }
  }
  {title}
  {description}
  {children}
  closeDisabled={busy}
  contentProps={{
    escapeKeydownBehavior: busy ? "ignore" : "close",
    interactOutsideBehavior: busy ? "ignore" : "close",
    onCloseAutoFocus: onclosefocus,
  }}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
>
  {#snippet footer()}
    <Button variant="neutral" size="control" disabled={busy} onclick={oncancel}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      size="control"
      loading={busy}
      disabled={failed}
      onclick={onconfirm}
      >{uncertain && !failed
        ? m.project_create_check_again()
        : m.auth_confirm()}</Button
    >
  {/snippet}
</Dialog>
