<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Dialog from "$ui/shared/dialog.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";

  import ConversationAction from "./conversation-action.svelte";
  import type { CloseActionMenu } from "./view-types.js";

  let {
    label,
    disabled,
    mobilePresentation = "sheet",
    trigger,
    triggerRef = $bindable(null),
    children,
  }: {
    label: string;
    disabled?: boolean;
    mobilePresentation?: "popover" | "sheet";
    trigger: Snippet;
    triggerRef?: HTMLButtonElement | null;
    children: Snippet<[open: boolean, close: CloseActionMenu]>;
  } = $props();
  const id = $props.id();
  let chooser = $state<"popover" | "sheet">();
  let afterClose: (() => void) | undefined;

  // Choose on activation: rotating must not unmount an open menu or its dialogs.
  function setOpen(open: boolean) {
    chooser = open
      ? mobilePresentation === "popover" ||
        window.matchMedia(desktopMediaQueries.md).matches
        ? "popover"
        : "sheet"
      : undefined;
  }
  function close(next?: () => void) {
    afterClose = next;
    setOpen(false);
  }
  function onCloseAutoFocus(event: Event) {
    if (triggerRef?.isConnected) {
      event.preventDefault();
      triggerRef.focus({ preventScroll: true });
    }
    // Let the menu release its focus scope before opening another dialog.
    const next = afterClose;
    afterClose = undefined;
    next?.();
  }
</script>

<Popover
  bind:open={() => chooser === "popover", setOpen}
  {label}
  bind:triggerRef
  triggerProps={{ disabled }}
  contentProps={{
    id: `${id}-popover`,
    dir: getTextDirection(),
    class:
      mobilePresentation === "popover"
        ? "w-max min-w-[min(16.5rem,calc(100vw-24px))] p-2 [&&]:max-w-[min(20rem,calc(100vw-24px))]"
        : "w-66 p-2",
    onCloseAutoFocus,
  }}
>
  {#snippet triggerButton({ props })}
    <ConversationAction
      {...props}
      {label}
      aria-controls={chooser && `${id}-${chooser}`}
      aria-expanded={chooser !== undefined}
    >
      {@render trigger()}
    </ConversationAction>
  {/snippet}
  {@render children(chooser === "popover", close)}
</Popover>
{#if mobilePresentation === "sheet"}
  <Dialog
    bind:open={() => chooser === "sheet", setOpen}
    variant="participant-menu"
    title={label}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{ id: `${id}-sheet`, onCloseAutoFocus }}
  >
    {@render children(chooser === "sheet", close)}
  </Dialog>
{/if}
