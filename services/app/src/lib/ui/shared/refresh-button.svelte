<script lang="ts">
  import { onDestroy } from "svelte";
  import { on } from "svelte/events";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import { showErrorToast } from "./toast.js";

  let {
    onrefresh,
    disabled = false,
  }: {
    onrefresh: () => Promise<unknown>;
    disabled?: boolean;
  } = $props();

  const threshold = 88;
  let loading = $state(false);
  let progress = $state(0);
  let top = $state(0);
  let center = $state(0);
  const armed = $derived(progress === 1);
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });

  async function refresh() {
    if (disabled || loading) return;
    loading = true;
    try {
      await onrefresh();
    } catch {
      // Query observers resolve with their own Retry UI. A rejected handler
      // failed outside that flow and would otherwise give no feedback.
      if (!destroyed)
        showErrorToast({ id: "refresh", message: m.refresh_failed() });
    } finally {
      loading = false;
    }
  }

  function ownsGesture(node: Element) {
    if (
      node.matches(
        `input, textarea, select, [contenteditable], [role="textbox"],
         dialog, [role="dialog"], [role="alertdialog"], [role="slider"],
         [draggable="true"], [data-pannable], [data-order-row]`,
      )
    )
      return true;

    // Leave nested scrollers in control even at their own scroll boundary.
    const { overflowX, overflowY, touchAction } = getComputedStyle(node);
    return (
      touchAction === "none" ||
      (/auto|scroll/.test(overflowY) &&
        node.scrollHeight > node.clientHeight) ||
      (/auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth)
    );
  }

  function pullToRefresh(marker: HTMLElement) {
    const main = marker.closest("main");
    if (!main) return;

    let start: Touch | undefined;
    function reset() {
      start = undefined;
      progress = 0;
    }

    const begin = (event: TouchEvent) => {
      reset();
      if (
        event.defaultPrevented ||
        event.touches.length !== 1 ||
        main.scrollTop > 0 ||
        (window.visualViewport?.scale ?? 1) > 1 ||
        document.getSelection()?.isCollapsed === false
      )
        return;

      // Only inspect the touch path once, never during scrolling.
      for (const node of event.composedPath()) {
        if (node === main) break;
        if (node instanceof Element && ownsGesture(node)) return;
      }
      start = event.touches[0];
    };

    const track = (event: TouchEvent) => {
      if (!start) return;
      const release = event.type === "touchend";
      const touch = (release ? event.changedTouches : event.touches).item(0);
      if (
        event.defaultPrevented ||
        event.touches.length !== (release ? 0 : 1) ||
        touch?.identifier !== start.identifier ||
        main.scrollTop > 0
      ) {
        reset();
        return;
      }

      const dy = touch.clientY - start.clientY;
      const dx = Math.abs(touch.clientX - start.clientX);
      const downward = dy > dx * 1.25;
      if (release) {
        // A pull starting on a card must not also activate its link.
        if (progress && event.cancelable) event.preventDefault();
        const trigger = armed && dy >= threshold && downward;
        reset();
        if (trigger) void refresh();
        return;
      }
      if (!progress && Math.max(dx, Math.abs(dy)) < 6) return;
      if (!event.cancelable || !downward) {
        reset();
        return;
      }
      event.preventDefault();
      if (!progress) {
        const bounds = main.getBoundingClientRect();
        top = bounds.top;
        center = bounds.left + bounds.width / 2;
      }
      progress = Math.min(1, dy / threshold);
    };

    const containment = "any-pointer-coarse:overscroll-y-contain";
    const contained = main.classList.contains(containment);
    main.classList.add(containment);
    const listeners = [
      on(main, "touchstart", begin, { passive: true }),
      on(main, "touchmove", track, { passive: false }),
      on(main, "touchend", track),
      on(main, "touchcancel", reset),
    ];
    return () => {
      for (const remove of listeners) remove();
      if (!contained) main.classList.remove(containment);
      reset();
    };
  }
</script>

<Button
  variant="quiet"
  size="icon"
  title={m.refresh()}
  aria-label={m.refresh()}
  {loading}
  {disabled}
  onclick={refresh}
>
  <span
    class="icon-[lucide--refresh-cw] size-5"
    aria-hidden="true"
    {@attach disabled || loading ? undefined : pullToRefresh}
  ></span>
</Button>

<span aria-live="polite" class="sr-only">
  {loading ? m.workspace_page_loading() : ""}
</span>

{#if progress}
  <span
    aria-hidden="true"
    class={[
      `
        pointer-events-none fixed top-(--pull-top) left-(--pull-center) z-30
        grid size-10 -translate-x-1/2 place-items-center rounded-full
        shadow-card
      `,
      armed
        ? "bg-primary-base text-sky-white"
        : "bg-sky-white text-primary-base",
    ]}
    style:--pull-top={`${top + progress * 48}px`}
    style:--pull-center={`${center}px`}
  >
    <span
      class={[
        `
          size-5
          motion-safe:rotate-(--pull-angle)
        `,
        armed ? "icon-[lucide--check]" : "icon-[lucide--refresh-cw]",
      ]}
      style:--pull-angle={`${progress * 360}deg`}
    ></span>
  </span>
{/if}
