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

  const threshold = 80;
  const dragMultiplier = 0.5;
  const fingerThreshold = threshold / dragMultiplier;
  let distance = $state(0);
  let top = $state(0);
  let center = $state(0);

  // Material 3 resists the pull first, then applies tension to the arrow's travel.
  const pullProgress = $derived(distance / fingerThreshold);
  const indicatorProgress = $derived(
    refreshing ? 1 : Math.min(1, pullProgress) + tension(pullProgress),
  );
  const offset = $derived(threshold * indicatorProgress - 40);
  const adjustedPercent = $derived(
    Math.min(1, Math.max(0, (indicatorProgress - 0.4) / 0.6)),
  );
  const endTrim = $derived(0.8 * adjustedPercent);
  const rotation = $derived(
    (-0.25 + 0.4 * adjustedPercent + tension(indicatorProgress)) * 0.5,
  );

  function tension(progress: number) {
    const overshoot = Math.min(2, Math.max(0, progress - 1));
    return overshoot - (overshoot * overshoot) / 4;
  }

  function observeMainBounds(circle: HTMLElement) {
    const main = circle.closest("main");
    if (!main) return;

    const measure = () => {
      const bounds = main.getBoundingClientRect();
      top = bounds.top;
      center = bounds.left + bounds.width / 2;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    return () => {
      observer.disconnect();
    };
  }

  function retract(node: HTMLElement) {
    // Svelte can reuse this transition after an interrupted outro. Measure each time.
    return () =>
      fly(node, {
        y: top - node.getBoundingClientRect().bottom,
        duration: prefersReducedMotion.current ? 0 : 240,
      });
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
        const trigger =
          distance >= fingerThreshold && dy >= fingerThreshold && downward;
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
    pointer-events-none fixed top-(--pull-top) bottom-0 left-(--pull-center)
    z-30 flex w-24 -translate-x-1/2 justify-center overflow-hidden
  "
  style:--pull-top={`${top}px`}
  style:--pull-center={`${center}px`}
  {@attach disabled || refreshing ? undefined : pullToRefresh}
>
  {#if distance || refreshing}
    <span
      class={[
        `
          grid size-[40px] translate-y-(--pull-offset) place-items-center
          rounded-full bg-sky-white text-primary-base shadow-card
        `,
        refreshing &&
          `
            motion-safe:transition-transform motion-safe:duration-200
            motion-safe:ease-out
          `,
      ]}
      style:--pull-offset={`${offset}px`}
      {@attach observeMainBounds}
      out:retract
    >
      {#if refreshing}
        <span class="flex" role="progressbar" aria-label={m.refresh()}>
          <Spinner size={24} />
        </span>
      {:else}
        <svg
          aria-hidden="true"
          class={["size-[28px]", indicatorProgress < 1 && "opacity-60"]}
          viewBox="-14 -14 28 28"
        >
          <g
            transform={`rotate(${prefersReducedMotion.current ? 0 : rotation * 360})`}
          >
            <circle
              r="8.75"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              pathLength="1"
              stroke-dasharray={`${endTrim} 1`}
            />
            <path
              d="M-5 0H5L0 5Z"
              fill="currentColor"
              transform={`rotate(${endTrim * 360}) translate(8.75 0) scale(${adjustedPercent})`}
            />
          </g>
        </svg>
      {/if}
    </span>
  {/if}
</span>
