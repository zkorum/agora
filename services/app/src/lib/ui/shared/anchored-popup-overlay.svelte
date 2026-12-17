<script lang="ts">
  import { autoUpdate } from "@floating-ui/dom";
  import { Popover } from "bits-ui";
  import { on } from "svelte/events";
  import { MediaQuery } from "svelte/reactivity";

  let {
    open,
    anchor,
    kind,
    layer = "z-79",
  }: {
    open: boolean;
    anchor: HTMLElement | null | undefined;
    kind: "popover" | "menu" | "select" | "combobox";
    layer?: "z-79" | "z-89" | "z-99";
  } = $props();

  const coarse = new MediaQuery("(pointer: coarse)");
  let touch = $state<boolean>();

  // Use the opener's actual pointer on hybrid devices; keyboard/programmatic
  // opens fall back to the primary pointer. No page-level input interception.
  function observeOpener() {
    if (!anchor) return;
    const pointer = on(
      anchor,
      "pointerdown",
      (event) => {
        if (!open) touch = event.pointerType === "touch";
      },
      { capture: true, passive: true },
    );
    const key = on(anchor, "keydown", () => {
      if (!open) touch = undefined;
    });
    return () => {
      pointer();
      key();
    };
  }
  $effect(observeOpener);

  // Combobox is the exception: its editable control remains part of the popup.
  // Keep the hole aligned even in a scrolling dialog or after a layout shift.
  function exposeControl(node: HTMLElement) {
    const control = anchor;
    if (!control) return;
    return autoUpdate(control, node, () => {
      const box = control.getBoundingClientRect();
      const origin = node.getBoundingClientRect();
      node.style.setProperty("--l", `${box.left - origin.left}px`);
      node.style.setProperty("--r", `${box.right - origin.left}px`);
      node.style.setProperty("--t", `${box.top - origin.top}px`);
      node.style.setProperty("--b", `${box.bottom - origin.top}px`);
    });
  }
</script>

{#if open && (touch ?? coarse.current)}
  {#if kind === "popover"}
    <Popover.Overlay aria-hidden="true" class={["fixed inset-0", layer]} />
  {:else}
    <div
      aria-hidden="true"
      {@attach kind === "combobox" ? exposeControl : undefined}
      class={[
        "pointer-events-auto fixed inset-0",
        layer,
        kind === "combobox" &&
          `
            [clip-path:polygon(evenodd,0_0,100%_0,100%_100%,0_100%,0_0,var(--l)_var(--t),var(--l)_var(--b),var(--r)_var(--b),var(--r)_var(--t),var(--l)_var(--t))]
          `,
      ]}
    ></div>
  {/if}
{/if}
