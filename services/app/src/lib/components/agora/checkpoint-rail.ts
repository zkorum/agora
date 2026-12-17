// Scroll the rail, not the report or page that contains it.
export function revealCheckpoint(marker: HTMLElement) {
  const rail = marker.parentElement?.parentElement;
  if (!rail) return;
  const bounds = marker.getBoundingClientRect();
  rail.scrollLeft +=
    bounds.left -
    rail.getBoundingClientRect().left +
    (bounds.width - rail.clientWidth) / 2;
}

export function panCheckpointRail(rail: HTMLElement) {
  let finishGesture: (() => void) | undefined;
  let suppressClick = false;

  const resize = new ResizeObserver(() => {
    rail.toggleAttribute("data-pannable", rail.scrollWidth > rail.clientWidth);
    const selected = rail.querySelector('[aria-current="step"]')?.parentElement;
    if (selected) revealCheckpoint(selected);
  });
  resize.observe(rail);
  if (rail.firstElementChild) resize.observe(rail.firstElementChild);

  function onWheel(event: WheelEvent) {
    if (
      event.ctrlKey ||
      event.shiftKey ||
      Math.abs(event.deltaX) >= Math.abs(event.deltaY)
    )
      return;
    const direction = getComputedStyle(rail).direction === "rtl" ? -1 : 1;
    const scroll = rail.scrollLeft * direction;
    // At either end let ordinary vertical scrolling continue up the page.
    if (
      event.deltaY > 0
        ? scroll >= rail.scrollWidth - rail.clientWidth - 1
        : scroll <= 1
    )
      return;
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? rail.clientWidth
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : 1;
    event.preventDefault();
    rail.scrollLeft += event.deltaY * direction * unit;
  }

  function onDown(event: PointerEvent) {
    suppressClick = false;
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      rail.scrollWidth <= rail.clientWidth
    )
      return;
    finishGesture?.();
    const { pointerId, clientX } = event;
    const startScroll = rail.scrollLeft;
    let dragging = false;
    function finish() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", finish);
      rail.removeEventListener("lostpointercapture", onEnd);
      if (rail.hasPointerCapture(pointerId))
        rail.releasePointerCapture(pointerId);
      rail.removeAttribute("data-dragging");
      finishGesture = undefined;
    }
    function onEnd(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      suppressClick = dragging && e.type === "pointerup";
      finish();
    }
    function onMove(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      if ((e.buttons & 1) === 0) {
        finish();
        return;
      }
      const distance = e.clientX - clientX;
      if (!dragging) {
        if (Math.abs(distance) < 4) return;
        // Capture only after a drag so an ordinary click still selects a checkpoint.
        rail.setPointerCapture(pointerId);
        rail.setAttribute("data-dragging", "");
        dragging = true;
      }
      rail.scrollLeft = startScroll - distance;
    }
    finishGesture = finish;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", finish);
    rail.addEventListener("lostpointercapture", onEnd);
  }

  function onClick(event: MouseEvent) {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }
  rail.addEventListener("wheel", onWheel, { passive: false });
  rail.addEventListener("pointerdown", onDown);
  rail.addEventListener("click", onClick, true);
  return () => {
    finishGesture?.();
    resize.disconnect();
    rail.removeEventListener("wheel", onWheel);
    rail.removeEventListener("pointerdown", onDown);
    rail.removeEventListener("click", onClick, true);
  };
}
