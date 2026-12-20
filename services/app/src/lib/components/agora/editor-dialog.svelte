<script lang="ts">
  import { onDestroy, type Snippet } from "svelte";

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
          save: (
            exitingThroughNavigation: boolean,
          ) => boolean | Promise<boolean | undefined>;
          disabled?: boolean;
          description?: string;
          navigationOnly?: boolean;
          includeCancel?: boolean;
          getErrorMessage?: () => string | undefined;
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
    onNavigationDiscard,
    onDiscardPublishedChanges,
    onLocalClose,
    children,
    footer: editorFooter,
    ...dialog
  }: Omit<DialogProps, "open" | "footer" | "contentRef" | "closeDisabled"> &
    DismissPolicy & {
      open: boolean;
      dirty: boolean;
      busy?: boolean;
      guardNavigation?: boolean;
      onLocalClose?: () => void;
      children: Snippet;
      saveConfirmation?: Snippet;
      onNavigationDiscard?: () => void;
      onDiscardPublishedChanges?: () => void;
      footer?: Snippet<[requestCancel: () => void]>;
    } = $props();

  let decision = $state.raw<{
    mode: "discard" | "published-discard" | "save-changes";
    afterClose?: () => void;
    onExit?: () => void;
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
    onExit,
  }: {
    intent: "cancel" | "dismiss";
    afterClose?: () => void;
    onExit?: () => void;
  }) {
    if (!open || busy || decision) return;
    if (
      (intent === "cancel" || dismissPolicy === "confirm-if-dirty") &&
      dirty
    ) {
      decision = {
        mode:
          saveOnExit &&
          (afterClose || intent === "dismiss" || saveOnExit.includeCancel) &&
          (!saveOnExit.navigationOnly || afterClose)
            ? "save-changes"
            : "discard",
        afterClose,
        onExit,
        status: "ready",
      };
    } else {
      onExit?.();
      finishClose(afterClose);
    }
  }
  function finishClose(afterClose?: () => void) {
    open = false;
    // The navigation guard already owns the destination when it supplies
    // afterClose; the dialog's own close action must not navigate as well.
    if (afterClose) afterClose();
    else onLocalClose?.();
  }
  function requestCancel() {
    requestClose({ intent: "cancel" });
  }
  function requestDismiss(afterClose?: () => void) {
    requestClose({ intent: "dismiss", afterClose });
  }
  function requestPageExit(afterClose?: () => void) {
    if (!open || busy || decision) return;
    decision = {
      mode: "published-discard",
      afterClose,
      onExit: onDiscardPublishedChanges,
      status: "ready",
    };
  }
  const register = getEditorRegistration();
  function needsDecision() {
    return (
      busy || !!decision || (dismissPolicy === "confirm-if-dirty" && dirty)
    );
  }
  // Stack actual dialog content in opening order. Changing a draft must not
  // re-register the editor or move it above an open child.
  function registerContent() {
    if (!open) return;
    const unregister = guardNavigation
      ? register?.({
          needsDecision,
          requestClose: requestDismiss,
          requestPageExit: onDiscardPublishedChanges
            ? requestPageExit
            : undefined,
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
        saved = await handler.save(request.afterClose !== undefined);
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
    } else if (request.afterClose) onNavigationDiscard?.();
    decision = undefined;
    request.onExit?.();
    finishClose(request.afterClose);
  }
</script>

{#snippet footer()}
  {@render editorFooter?.(requestCancel)}
{/snippet}

<Dialog
  {...dialog}
  variant={dialog.variant ?? (dialog.wide ? "editor" : undefined)}
  footer={editorFooter ? footer : undefined}
  {registerContent}
  viewGuard={{
    needsDecision,
    exit: (onExit: () => void) => {
      requestClose({ intent: "dismiss", onExit });
    },
  }}
  closeDisabled={pending}
  bind:open={
    () => open,
    (next) => {
      if (!next) requestDismiss();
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
      ? (saveOnExit?.getErrorMessage?.() ?? m.authoring_action_failed())
      : undefined}
    oncancel={() => {
      if (!pending) decision = undefined;
    }}
    onresolve={resolve}
  />
</Dialog>
