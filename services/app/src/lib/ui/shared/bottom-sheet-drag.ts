import { on } from "svelte/events";

interface GripGesture {
  pointerId: number;
  startX: number;
  startY: number;
  intent: "tap" | "pull" | "ignore";
}

/** Enhance the mobile grip. Bits UI still owns dismissal, focus and scroll locking. */
export function bottomSheetDrag(handle: HTMLButtonElement) {
  const sheet = handle.closest<HTMLElement>('[role="dialog"]');
  if (!sheet) return;

  let gesture: GripGesture | undefined;
  let suppressClick = false;

  const down = (event: PointerEvent) => {
    if (gesture || !event.isPrimary || event.button !== 0 || handle.disabled)
      return;
    gesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      intent: "tap",
    };
    suppressClick = false;
    handle.setPointerCapture(event.pointerId);
  };

  const track = (event: PointerEvent) => {
    if (event.pointerId !== gesture?.pointerId) return;
    const dy = event.clientY - gesture.startY;
    const dx = Math.abs(event.clientX - gesture.startX);
    if (gesture.intent === "tap" && Math.max(dx, Math.abs(dy)) > 6) {
      gesture.intent = dy > dx ? "pull" : "ignore";
      if (gesture.intent === "pull")
        sheet.setAttribute("data-sheet-dragging", "");
    }
    const offset = Math.max(0, dy);
    if (event.type === "pointermove") {
      if (gesture.intent === "pull")
        sheet.style.setProperty("--sheet-drag-y", `${offset}px`);
      return;
    }
    const released = event.type === "pointerup";
    suppressClick = !released || gesture.intent !== "tap";
    const dismiss =
      released &&
      gesture.intent === "pull" &&
      offset >= Math.min(96, sheet.offsetHeight / 4);
    gesture = undefined;
    sheet.removeAttribute("data-sheet-dragging");
    sheet.style.removeProperty("--sheet-drag-y");
    if (dismiss) {
      sheet.style.setProperty("--sheet-exit-y", `${offset}px`);
      handle.click();
      // Controlled drawers can reject the close (e.g. an unsaved draft).
      requestAnimationFrame(() => {
        if (sheet.dataset.state !== "closed")
          sheet.style.removeProperty("--sheet-exit-y");
      });
    }
  };

  function click(event: MouseEvent) {
    // Keep keyboard activation and the explicit close above. Ignore only the
    // browser's synthesized click after a drag, including a short pull.
    if (suppressClick && event.detail !== 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  const removeListeners = [
    on(handle, "pointerdown", down),
    on(handle, "pointermove", track),
    on(handle, "pointerup", track),
    on(handle, "pointercancel", track),
    on(handle, "lostpointercapture", track),
    on(handle, "click", click, { capture: true }),
  ];
  return () => {
    for (const remove of removeListeners) remove();
    if (gesture && handle.hasPointerCapture(gesture.pointerId))
      handle.releasePointerCapture(gesture.pointerId);
    sheet.removeAttribute("data-sheet-dragging");
    sheet.style.removeProperty("--sheet-drag-y");
    sheet.style.removeProperty("--sheet-exit-y");
  };
}
