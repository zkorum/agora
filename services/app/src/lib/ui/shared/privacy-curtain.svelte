<script lang="ts">
  import { type Snippet, tick } from "svelte";

  let { labelledBy, children }: { labelledBy: string; children: Snippet } =
    $props();

  async function restoreFocus(opener: Element | null) {
    // Svelte can detach the dialog before close() can return focus.
    await tick();
    if (
      document.activeElement === document.body &&
      opener instanceof HTMLElement &&
      opener !== document.body &&
      opener.isConnected &&
      !opener.closest('[hidden], [inert], [aria-hidden="true"], :disabled')
    ) {
      opener.focus({ preventScroll: true });
    }
  }

  function coverWorkspace(dialog: HTMLDialogElement) {
    const opener = document.activeElement;
    // Hide body-level portals too, without removing editors from layout.
    const classes = document.body.classList;
    const wasHidden = classes.contains("invisible");
    classes.add("invisible");
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      // Older Safari and Firefox lack native modal semantics and autofocus.
      dialog.setAttribute("open", "");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    }
    return () => {
      if (!wasHidden) classes.remove("invisible");
      if (typeof dialog.close === "function") dialog.close();
      void restoreFocus(opener);
    };
  }

  // Don't let outside interactions dismiss a portal behind the curtain.
  function stop(event: Event) {
    event.stopPropagation();
  }
</script>

<dialog
  {@attach coverWorkspace}
  aria-labelledby={labelledBy}
  oncancel={(event) => {
    event.preventDefault();
  }}
  onkeydown={stop}
  onpointerdown={stop}
  onfocusin={stop}
  class="
    pointer-events-auto visible fixed inset-0 z-9999 grid size-full max-h-none
    max-w-none place-content-center justify-items-center gap-4 overflow-auto
    overscroll-contain bg-background p-6 text-center text-foreground
    backdrop:bg-background
  "
>
  {@render children()}
</dialog>
