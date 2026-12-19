<script lang="ts">
  import { on } from "svelte/events";
  import { prefersReducedMotion } from "svelte/motion";
  import { fly } from "svelte/transition";

  import * as m from "#lib/paraglide/messages.js";

  import Spinner from "./spinner.svelte";

  let {
    onrefresh,
    disabled,
    refreshing,
  }: {
    onrefresh: () => void;
    disabled: boolean;
    refreshing: boolean;
  } = $props();

  const threshold = 64;
  let distance = $state(0);
  let top = $state(0);
  let center = $state(0);
  const progress = $derived(Math.min(1, distance / threshold));
  // Reveal the 40px circle, then resist further travel past its resting point.
  const offset = $derived(
    refreshing
      ? 20
      : -40 +
          progress * 60 +
          Math.min(40, Math.max(0, distance - threshold) / 3),
  );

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
      distance = 0;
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
        if (distance && event.cancelable) event.preventDefault();
        const trigger = distance >= threshold && dy >= threshold && downward;
        reset();
        if (trigger) onrefresh();
        return;
      }
      if (!distance && Math.max(dx, Math.abs(dy)) < 6) return;
      if (!event.cancelable || !downward) {
        reset();
        return;
      }
      event.preventDefault();
      if (!distance) {
        const bounds = main.getBoundingClientRect();
        top = bounds.top;
        center = bounds.left + bounds.width / 2;
      }
      distance = dy;
    };

    const listeners = [
      on(main, "touchstart", begin, { passive: true }),
      on(main, "touchmove", track, { passive: false }),
      on(main, "touchend", track),
      on(main, "touchcancel", reset),
    ];
    return () => {
      for (const remove of listeners) remove();
      reset();
    };
  }
</script>

<span
  aria-live="polite"
  class="
    pointer-events-none fixed top-(--pull-top) left-(--pull-center) z-30 flex
    h-32 w-24 -translate-x-1/2 justify-center overflow-hidden
  "
  style:--pull-top={`${top}px`}
  style:--pull-center={`${center}px`}
  {@attach disabled || refreshing ? undefined : pullToRefresh}
>
  {#if distance || refreshing}
    <span
      class={[
        `
          grid size-10 translate-y-(--pull-offset) place-items-center
          rounded-full bg-sky-white text-primary-base opacity-(--pull-opacity)
          shadow-card
        `,
        refreshing &&
          `
            motion-safe:transition-transform motion-safe:duration-200
            motion-safe:ease-out
          `,
      ]}
      style:--pull-offset={`${offset}px`}
      style:--pull-opacity={refreshing ? 1 : progress}
      out:fly={{ y: -60, duration: prefersReducedMotion.current ? 0 : 240 }}
    >
      {#if refreshing}
        <span class="flex" role="progressbar" aria-label={m.refresh()}>
          <Spinner size={24} />
        </span>
      {:else}
        <span
          aria-hidden="true"
          class="
            icon-[lucide--refresh-cw] size-5
            motion-safe:rotate-(--pull-angle)
          "
          style:--pull-angle={`${progress * 360}deg`}
        ></span>
      {/if}
    </span>
  {/if}
</span>
