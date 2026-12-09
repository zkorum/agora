<script lang="ts">
  import { onDestroy, type Snippet } from "svelte";
  import { createAttachmentKey } from "svelte/attachments";

  import * as m from "#lib/paraglide/messages.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Dialog from "$ui/shared/dialog.svelte";
  import type { DialogProps } from "$ui/shared/view-types.js";

  import EditorDecisionDialog from "./editor-decision-dialog.svelte";

  type DismissPolicy =
    | { dismissPolicy: "close"; saveOnExit?: never }
    | {
        dismissPolicy?: "confirm-if-dirty";
        saveOnExit?: {
          // A nested confirmation can return undefined to resume editing.
          save: () => boolean | Promise<boolean | undefined>;
          disabled?: boolean;
          description?: string;
          validate?: () => boolean;
          focusInvalid?: () => void;
        };
      };

  let {
    open = $bindable(),
    dirty,
    busy = false,
    guardNavigation = true,
    dismissPolicy = "confirm-if-dirty",
    saveOnExit,
    saveConfirmation,
    backOnDismiss,
    children,
    footer: editorFooter,
    ...dialog
  }: Omit<DialogProps, "open" | "footer" | "contentRef" | "closeDisabled"> &
    DismissPolicy & {
      open: boolean;
      dirty: boolean;
      busy?: boolean;
      guardNavigation?: boolean;
      backOnDismiss?: () => void;
      children: Snippet;
      saveConfirmation?: Snippet;
      footer?: Snippet<[requestCancel: () => void]>;
    } = $props();

  let decision = $state.raw<{
    mode: "discard" | "save-changes";
    afterClose?: () => void;
    status: "ready" | "saving" | "failed";
  }>();
  const pending = $derived(busy || decision?.status === "saving");
  let focusInvalidOnClose: (() => void) | undefined;
  // The caller can close and reuse this instance while an asynchronous save
  // is pending. A result from the old opening must not close the new one or
  // replay its navigation.
  function resetDecision() {
    decision = undefined;
    focusInvalidOnClose = undefined;
  }
  onDestroy(resetDecision);
  function requestClose({
    intent,
    afterClose,
  }: {
    intent: "cancel" | "dismiss";
    afterClose?: () => void;
  }) {
    if (!open || busy || decision) return;
    if (
      (intent === "cancel" || dismissPolicy === "confirm-if-dirty") &&
      dirty
    ) {
      decision = {
        mode: intent === "dismiss" && saveOnExit ? "save-changes" : "discard",
        afterClose,
        status: "ready",
      };
    } else {
      open = false;
      afterClose?.();
    }
  }
  function requestCancel() {
    requestClose({ intent: "cancel" });
  }
  function requestDismiss(afterClose?: () => void) {
    requestClose({ intent: "dismiss", afterClose });
  }
  const register = getEditorRegistration();
  const registrationKey = createAttachmentKey();
  // Stack actual dialog content in opening order. Changing a draft must not
  // re-register the editor or move it above an open child.
  function registerContent() {
    if (!open) return;
    const unregister = guardNavigation
      ? register?.({
          needsDecision: () =>
            busy ||
            !!decision ||
            (dismissPolicy === "confirm-if-dirty" && dirty),
          requestClose: requestDismiss,
        })
      : undefined;
    return () => {
      unregister?.();
      if (!open) resetDecision();
    };
  }
  async function resolve(action: "discard" | "save") {
    const request = decision;
    if (!open || !request || pending) return;
    if (action === "save") {
      const handler = saveOnExit;
      if (request.mode !== "save-changes" || !handler || handler.disabled)
        return;
      const attempt = { ...request, status: "saving" as const };
      decision = attempt;
      const isCurrentAttempt = () => open && decision === attempt;
      let saved: boolean | undefined;
      try {
        if (handler.validate && !handler.validate()) {
          focusInvalidOnClose = handler.focusInvalid;
          decision = undefined;
          return;
        }
        saved = await handler.save();
      } catch {
        saved = false;
      }
      if (!isCurrentAttempt()) return;
      if (saved === undefined) {
        decision = undefined;
        return;
      }
      if (!saved) {
        decision = { ...request, status: "failed" };
        return;
      }
    }
    decision = undefined;
    open = false;
    request.afterClose?.();
  }
</script>

{#snippet footer()}
  {@render editorFooter?.(requestCancel)}
{/snippet}

<Dialog
  {...dialog}
  footer={editorFooter ? footer : undefined}
  contentProps={{ ...dialog.contentProps, [registrationKey]: registerContent }}
  closeDisabled={pending}
  bind:open={
    () => open,
    (next) => {
      if (!next && !pending && !decision) {
        if (backOnDismiss) backOnDismiss();
        else requestDismiss();
      }
    }
  }
>
  {@render children()}
  {#if !decision}{@render saveConfirmation?.()}{/if}
  <EditorDecisionDialog
    saveConfirmation={decision ? saveConfirmation : undefined}
    mode={open ? decision?.mode : undefined}
    dir={dialog.dir}
    {pending}
    saveDisabled={saveOnExit?.disabled}
    saveDescription={saveOnExit?.description}
    onclosefocus={(event: Event) => {
      const focus = focusInvalidOnClose;
      focusInvalidOnClose = undefined;
      if (!open) {
        // The parent dialog, not this closing confirmation, restores its opener.
        event.preventDefault();
      } else if (focus) {
        event.preventDefault();
        focus();
      }
    }}
    errorMessage={decision?.status === "failed"
      ? m.authoring_action_failed()
      : undefined}
    oncancel={() => {
      if (!pending) decision = undefined;
    }}
    onresolve={resolve}
  />
</Dialog>
