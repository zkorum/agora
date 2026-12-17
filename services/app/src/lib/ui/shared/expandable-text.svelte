<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";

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

  async function toggle(event: MouseEvent & { currentTarget: HTMLElement }) {
    event.stopPropagation();
    const button = event.currentTarget;
    if (reader) {
      // Safari need not focus a pointer-activated button. Moving focus from
      // this opener into the dialog also cancels a pending automatic advance.
      button.focus({ preventScroll: true });
      reader.open(button);
      return;
    }
    expanded = !expanded;
    // Expansion can move the focused toggle past the viewport. Keep keyboard
    // focus visible without skipping the newly revealed text for pointer users.
    if (!expanded || event.detail === 0) {
      await tick();
      button.scrollIntoView({ block: "nearest" });
    }
  }
</script>

<div class={["w-full min-w-0", className]} style:--lines={lineCount}>
  <div
    id={contentId}
    tabindex="-1"
    {@attach reader?.label === undefined ? observeOverflow : undefined}
    class={[
      "m-0 wrap-anywhere whitespace-pre-wrap",
      contentClass,
      !inlineExpanded && "line-clamp-(--preview-lines,var(--lines))",
    ]}
  >
    {#if children}{@render children()}{:else}{text}{/if}
  </div>
  {#if toggleLabel !== undefined}
    <Button
      variant="unstyled"
      bind:ref={toggleButton}
      class={[
        `
          relative z-1 mt-2 block w-fit cursor-pointer rounded-xs bg-transparent
          p-0 text-start font-medium
          hover:underline
          focus-visible:outline-3 focus-visible:outline-offset-3
          focus-visible:outline-primary-light
        `,
        !overflowing && reader?.detailsLabel !== undefined
          ? "text-ink-light"
          : "text-primary-base",
        reader && "min-h-11",
        toggleClass,
      ]}
      type="button"
      aria-haspopup={reader ? "dialog" : undefined}
      aria-describedby={reader ? contentId : undefined}
      aria-expanded={reader ? undefined : expanded}
      aria-controls={reader ? undefined : contentId}
      onclick={toggle}>{toggleLabel}</Button
    >
  {/if}
</div>
