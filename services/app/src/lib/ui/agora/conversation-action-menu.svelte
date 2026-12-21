<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Dialog from "$ui/shared/dialog.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";

  import ActionMenuIntroduction from "./action-menu-introduction.svelte";
  import ConversationAction from "./conversation-action.svelte";
  import type { CloseActionMenu } from "./view-types.js";

  let {
    label,
    outlined,
    introduction,
    disabled,
    mobilePresentation = "sheet",
    trigger,
    triggerRef = $bindable(null),
    onOpenChange,
    children,
  }: {
    label: string;
    outlined?: boolean;
    introduction?: { title: string; description: string };
    disabled?: boolean;
    mobilePresentation?: "popover" | "sheet";
    trigger: Snippet;
    triggerRef?: HTMLButtonElement | null;
    onOpenChange?: (open: boolean) => void;
    children: Snippet<[open: boolean, close: CloseActionMenu]>;
  } = $props();
  const id = $props.id();
  let chooser = $state<"popover" | "sheet">();
  let afterClose: (() => void) | undefined;

  function setOpen(open: boolean) {
    chooser = open
      ? mobilePresentation === "popover" ||
        window.matchMedia(desktopMediaQueries.md).matches
        ? "popover"
        : "sheet"
      : undefined;
    onOpenChange?.(open);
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
  label={introduction?.title ?? label}
  bind:triggerRef
  triggerProps={{ disabled }}
  contentProps={{
    id: `${id}-popover`,
    dir: getTextDirection(),
    "aria-describedby": introduction ? `${id}-description` : undefined,
    class:
      mobilePresentation === "popover"
        ? "w-max min-w-[min(16.5rem,calc(100vw-24px))] p-2 [&&]:max-w-[min(20rem,calc(100vw-24px))]"
        : introduction
          ? "w-78 p-2"
          : "w-66 p-2",
    onOpenAutoFocus(event: Event) {
      if (!introduction) return;
      const heading = document.getElementById(`${id}-heading`);
      if (!heading) return;
      event.preventDefault();
      heading.focus({ preventScroll: true });
    },
    onCloseAutoFocus,
  }}
>
  {#snippet triggerButton({ props })}
    <ConversationAction
      {...props}
      {label}
      {outlined}
      aria-controls={chooser && `${id}-${chooser}`}
      aria-expanded={chooser !== undefined}
    >
      {@render trigger()}
    </ConversationAction>
  {/snippet}
  {#if introduction}
    <ActionMenuIntroduction {id} {...introduction} />
  {/if}
  {@render children(chooser === "popover", close)}
</Popover>
{#if mobilePresentation === "sheet"}
  <Dialog
    bind:open={() => chooser === "sheet", setOpen}
    variant={introduction ? "participant-action" : "participant-menu"}
    title={introduction?.title ?? label}
    description={introduction?.description}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{ id: `${id}-sheet`, onCloseAutoFocus }}
  >
    {@render children(chooser === "sheet", close)}
  </Dialog>
{/if}
