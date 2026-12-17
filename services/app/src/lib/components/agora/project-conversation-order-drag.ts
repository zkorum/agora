/** Mouse uses native drag and autoscroll. On a touchscreen an ordinary swipe
 * scrolls the dialog; only a stationary long press starts a reorder. */
export function attachConversationOrderDrag({
  list,
  enabled,
  highlight,
  drop,
}: {
  list: HTMLOListElement;
  enabled: () => boolean;
  highlight: (drag?: { draggedId: string; targetId?: string }) => void;
  drop: (input: { id: string; targetId: string }) => void;
}) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const scroller = list.closest<HTMLElement>("[data-dialog-scroll-body]");
  let dragged: string | undefined;
  let press: { x: number; y: number; timer: number } | undefined;
  let lastTouch: Touch | undefined;
  let scrollFrame: number | undefined;

  function rowOf(element: EventTarget | null) {
    if (!(element instanceof Element)) return undefined;
    const row = element.closest<HTMLElement>("[data-order-row]");
    return row?.parentElement === list ? row : undefined;
  }
  function fromControl(element: EventTarget | null) {
    return (
      element instanceof Element &&
      Boolean(element.closest("[data-order-position]"))
    );
  }
  function reset() {
    if (press) window.clearTimeout(press.timer);
    if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
    scrollFrame = undefined;
    lastTouch = undefined;
    press = undefined;
    dragged = undefined;
    highlight();
  }
  function finish(targetId: string | undefined) {
    if (enabled() && dragged && targetId) drop({ id: dragged, targetId });
    reset();
  }
  function underFinger(touch: Touch) {
    return rowOf(document.elementFromPoint(touch.clientX, touch.clientY))
      ?.dataset.orderRow;
  }

  function updateTouchTarget() {
    scrollFrame = undefined;
    const touch = lastTouch;
    if (!touch || !dragged) return;
    highlight({ draggedId: dragged, targetId: underFinger(touch) });
    if (!scroller) return;
    const bounds = scroller.getBoundingClientRect();
    if (
      touch.clientX < bounds.left ||
      touch.clientX > bounds.right ||
      touch.clientY < bounds.top ||
      touch.clientY > bounds.bottom
    )
      return;
    const edge = Math.min(42, bounds.height / 4);
    const step =
      touch.clientY < bounds.top + edge
        ? -6
        : touch.clientY > bounds.bottom - edge
          ? 6
          : 0;
    if (!step) return;
    // Keep scrolling beneath a stationary finger while it stays near an edge.
    const previous = scroller.scrollTop;
    scroller.scrollTop += step;
    if (scroller.scrollTop !== previous)
      scrollFrame = requestAnimationFrame(updateTouchTarget);
  }

  list.addEventListener(
    "pointerdown",
    (event) => {
      const row = rowOf(event.target);
      if (row)
        row.draggable =
          enabled() &&
          event.pointerType !== "touch" &&
          !fromControl(event.target);
    },
    options,
  );
  list.addEventListener(
    "dragstart",
    (event) => {
      const id = rowOf(event.target)?.dataset.orderRow;
      if (
        !enabled() ||
        !id ||
        fromControl(event.target) ||
        !event.dataTransfer
      ) {
        event.preventDefault();
        return;
      }
      dragged = id;
      highlight({ draggedId: id });
      event.dataTransfer.effectAllowed = "move";
      // Firefox needs a drag item. Keep the actual ID inside this list, even
      // when the user drops onto another tab or an external application.
      event.dataTransfer.setData("application/x-agora-reorder", "");
    },
    options,
  );
  list.addEventListener(
    "dragover",
    (event) => {
      if (!dragged) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      highlight({
        draggedId: dragged,
        targetId: rowOf(event.target)?.dataset.orderRow,
      });
    },
    options,
  );
  list.addEventListener(
    "drop",
    (event) => {
      if (!dragged) return;
      event.preventDefault();
      finish(rowOf(event.target)?.dataset.orderRow);
    },
    options,
  );
  list.addEventListener("dragend", reset, options);

  list.addEventListener(
    "touchstart",
    (event) => {
      reset();
      const id = rowOf(event.target)?.dataset.orderRow;
      const touch = event.touches.item(0);
      if (
        !enabled() ||
        fromControl(event.target) ||
        !id ||
        !touch ||
        event.touches.length !== 1
      )
        return;
      press = {
        x: touch.clientX,
        y: touch.clientY,
        timer: window.setTimeout(() => {
          if (!enabled()) return;
          dragged = id;
          highlight({ draggedId: id });
        }, 350),
      };
    },
    { ...options, passive: true },
  );
  list.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches.item(0);
      if (!press || !touch) return;
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      if (!dragged) {
        if (Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > 6)
          reset();
        return;
      }
      if (!event.cancelable) {
        reset();
        return;
      }
      event.preventDefault();
      lastTouch = touch;
      scrollFrame ??= requestAnimationFrame(updateTouchTarget);
    },
    { ...options, passive: false },
  );
  list.addEventListener(
    "touchend",
    (event) => {
      const touch = event.changedTouches.item(0);
      if (dragged && event.cancelable) event.preventDefault();
      finish(
        touch && dragged && event.touches.length === 0
          ? underFinger(touch)
          : undefined,
      );
    },
    options,
  );
  list.addEventListener("touchcancel", reset, options);
  list.addEventListener(
    "contextmenu",
    (event) => {
      if (press) event.preventDefault();
    },
    options,
  );
  return () => {
    reset();
    controller.abort();
  };
}
