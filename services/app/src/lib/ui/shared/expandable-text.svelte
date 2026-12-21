<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import ExpansionToggle from "./expansion-toggle.svelte";

  const instanceId = $props.id();
  let {
    text,
    contentId = instanceId,
    class: className,
    contentClass,
    toggleClass,
    children,
    lines = 10,
    expanded = $bindable(false),
    seeMoreLabel = m.common_see_more(),
    seeLessLabel = m.common_see_less(),
    reader,
  }: {
    contentId?: string;
    class?: string;
    contentClass?: string;
    toggleClass?: string;
    /** Fallback collapsed line count; use --preview-lines for responsive previews. */
    lines?: number;
    expanded?: boolean;
    seeMoreLabel?: string;
    seeLessLabel?: string;
    /** Open a reader instead of expanding in place. */
    reader?: { open: (opener: HTMLElement) => void } &
      // A linked-response reader uses one label regardless of truncation.
      (
        | { label: string; detailsLabel?: never }
        // Otherwise offer See more when clipped, and optional muted details when not.
        | { label?: never; detailsLabel?: string }
      );
  } & (
    { text: string; children?: never } | { text?: never; children: Snippet }
  ) = $props();

  let overflowing = $state(false);
  const inlineExpanded = $derived(!reader && expanded);
  const toggleLabel = $derived(
    reader?.label ??
      (inlineExpanded
        ? seeLessLabel
        : overflowing
          ? seeMoreLabel
          : reader?.detailsLabel),
  );
  const lineCount = $derived(Math.max(1, Math.floor(lines)));
  let toggleButton = $state.raw<HTMLElement | null>(null);
  let pinnedHeight = $state(0);

  function revealFocusedLink({ target }: FocusEvent) {
    if (
      !pinnedHeight ||
      !toggleButton ||
      !(target instanceof HTMLAnchorElement) ||
      !target.matches(":focus-visible")
    )
      return;
    if (
      target.getBoundingClientRect().bottom >
      toggleButton.getBoundingClientRect().top
    )
      target.scrollIntoView({ block: "center", behavior: "instant" });
  }

  function observeOverflow(element: HTMLElement): () => void {
    function measure(): void {
      // Only a collapsed box can tell us whether it needs a disclosure. Keep
      // its button mounted (and focused) across expansion and collapse.
      if (inlineExpanded) return;
      const needsDisclosure = element.scrollHeight > element.clientHeight + 1;
      if (
        !needsDisclosure &&
        reader?.detailsLabel === undefined &&
        toggleButton &&
        document.activeElement === toggleButton
      )
        element.focus({ preventScroll: true });
      overflowing = needsDisclosure;
    }

    const resizeObserver = new ResizeObserver(measure);
    function remeasureWhenVisible() {
      // Request a fresh initial size report. This works even if content
      // changed in a hidden panel that reopens at exactly its previous size.
      resizeObserver.unobserve(element);
      resizeObserver.observe(element);
    }
    // Replacing a full last line with longer text need not resize the clamped
    // box. Observe the actual content, including nested formatted paragraphs.
    const mutationObserver = new MutationObserver((records) => {
      if (
        inlineExpanded &&
        records.some((record) => record.type !== "attributes")
      )
        expanded = false;
      remeasureWhenVisible();
    });
    resizeObserver.observe(element);
    document.fonts.addEventListener("loadingdone", remeasureWhenVisible);
    mutationObserver.observe(element, {
      childList: true,
      characterData: true,
      attributeFilter: ["class", "style"],
      subtree: true,
    });

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      document.fonts.removeEventListener("loadingdone", remeasureWhenVisible);
    };
  }
</script>

<div
  class={[
    `
      w-full min-w-0
      scroll-mt-[calc(var(--analysis-sticky-top,0px)+var(--statement-sticky-height,0px)+0.5rem)]
    `,
    className,
  ]}
  style:--lines={lineCount}
  style:--toggle-height={pinnedHeight ? `${pinnedHeight}px` : undefined}
>
  <div
    id={contentId}
    tabindex="-1"
    onfocusin={revealFocusedLink}
    {@attach reader?.label === undefined ? observeOverflow : undefined}
    class={[
      "m-0 wrap-anywhere whitespace-pre-wrap",
      contentClass,
      pinnedHeight > 0 &&
        `
          [&_a]:scroll-mb-[calc(var(--toggle-height)+1rem+env(safe-area-inset-bottom,0px))]
        `,
      !inlineExpanded && "line-clamp-(--preview-lines,var(--lines))",
    ]}
  >
    {#if children}{@render children()}{:else}{text}{/if}
  </div>
  {#if toggleLabel !== undefined}
    <ExpansionToggle
      {contentId}
      label={toggleLabel}
      openReader={reader?.open}
      variant={!overflowing && reader?.detailsLabel !== undefined
        ? "muted"
        : "text"}
      bind:expanded
      bind:pinnedHeight
      bind:ref={toggleButton}
      class={toggleClass}
    />
  {/if}
</div>
