<script lang="ts">
  import { tick } from "svelte";

  import Button from "./button.svelte";
  import { observePinnedHeight } from "./observe-pinned-height.js";

  let {
    contentId,
    label,
    expanded = $bindable(false),
    pinnedHeight = $bindable(0),
    ref = $bindable(null),
    openReader,
    variant = "text",
    class: className,
  }: {
    contentId: string;
    label: string;
    expanded?: boolean;
    pinnedHeight?: number;
    ref?: HTMLElement | null;
    openReader?: (opener: HTMLElement) => void;
    variant?: "text" | "muted" | "quiet";
    class?: string;
  } = $props();

  const collapsible = $derived(expanded && !openReader);
  const quietPreview = $derived(variant === "quiet" && !collapsible);
  const observePinning = observePinnedHeight(
    (height) => (pinnedHeight = height),
  );
  let floating = $state(false);

  function observePosition(button: HTMLElement) {
    // The toggle is the last child. It fits inside the block minus its last
    // two pixels only when sticky positioning has lifted it over the text.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) floating = entry.intersectionRatio === 1;
      },
      { root: button.parentElement, rootMargin: "0px 0px -2px", threshold: 1 },
    );
    observer.observe(button);
    return () => {
      observer.takeRecords();
      observer.disconnect();
      floating = false;
    };
  }

  async function toggle(event: MouseEvent & { currentTarget: HTMLElement }) {
    event.stopPropagation();
    const button = event.currentTarget;
    if (openReader) {
      // Safari need not focus a pointer-activated button. Moving focus from
      // this opener into the dialog also cancels a pending automatic advance.
      button.focus({ preventScroll: true });
      openReader(button);
      return;
    }
    expanded = !expanded;
    if (expanded && event.detail !== 0) return;
    await tick();
    // Reveal the preview too, keeping the toggle reachable even when the
    // collapsed block is taller than the available space.
    if (!expanded) button.parentElement?.scrollIntoView({ block: "nearest" });
    button.scrollIntoView({ block: "nearest" });
  }
</script>

<Button
  {@attach collapsible && observePinning}
  {@attach pinnedHeight > 0 && observePosition}
  bind:ref
  variant={quietPreview ? "quiet" : "unstyled"}
  size="control"
  type="button"
  class={[
    "mt-2 w-fit max-w-full wrap-anywhere",
    collapsible &&
      `
        [--collapse-bottom:max(var(--sticky-bottom,0px),calc(0.75rem+env(safe-area-inset-bottom,0px)))]
      `,
    pinnedHeight > 0 ? "sticky bottom-(--collapse-bottom) z-2" : "relative z-1",
    !quietPreview &&
      `
        flex cursor-pointer items-center text-start font-medium
        hover:underline
        focus-visible:outline-3 focus-visible:outline-offset-3
        focus-visible:outline-primary-light
      `,
    variant === "quiet" && "text-sm",
    // Keep the same space for the icon in both positions. Wrapping the label
    // when pinned could otherwise make the button too tall to pin.
    collapsible && "gap-1",
    floating &&
      `
        rounded-full bg-sky-white/90 px-3 text-primary-dark shadow-sm inset-ring
        inset-ring-primary-lighter backdrop-blur-sm
      `,
    !floating &&
      variant === "quiet" &&
      collapsible &&
      `
        rounded-lg ps-4 pe-2 text-ink-dark
        hover:bg-sky-lighter
      `,
    !floating &&
      variant !== "quiet" && [
        "rounded-xs bg-transparent",
        collapsible && "pe-6",
        variant === "muted" ? "text-ink-light" : "text-primary-base",
      ],
    (openReader !== undefined || collapsible) && "min-h-11",
    className,
  ]}
  aria-haspopup={openReader ? "dialog" : undefined}
  aria-describedby={openReader ? contentId : undefined}
  aria-expanded={openReader ? undefined : expanded}
  aria-controls={openReader ? undefined : contentId}
  onclick={toggle}
>
  {#if collapsible}
    <!-- Observe the space occupied by other bars, including when a label
         wraps or a footer appears without resizing the scroll area. -->
    <span
      aria-hidden="true"
      data-pin-clearance
      class="
        pointer-events-none invisible absolute bottom-0
        h-[calc(var(--analysis-sticky-top,0px)+var(--statement-sticky-height,0px)+var(--collapse-bottom))]
        w-0
      "
    ></span>
    <span
      class={[
        "icon-[lucide--chevron-up] size-4 shrink-0",
        !floating && "invisible order-last",
      ]}
      aria-hidden="true"
    ></span>
  {/if}
  {label}
</Button>
