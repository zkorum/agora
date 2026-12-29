export function observeWorkspaceStickyRow(row: HTMLElement) {
  const shell = row.closest<HTMLElement>("[data-scroll-pane]");
  if (!shell) return;
  const measure = () => {
    let height = 0;
    for (const bar of shell.querySelectorAll<HTMLElement>(
      "main [data-workspace-sticky]",
    )) {
      const rowHeight = bar.offsetHeight;
      if (!rowHeight) continue;
      const style = getComputedStyle(bar);
      if (style.position === "sticky")
        height = Math.max(height, (parseFloat(style.top) || 0) + rowHeight);
    }
    shell.style.setProperty("--sticky-rows-height", `${height}px`);
  };
  const observer = new ResizeObserver(measure);
  observer.observe(row, { box: "border-box" });
  return () => {
    observer.disconnect();
    queueMicrotask(measure);
  };
}

export function observeFloatingAction(action: HTMLElement) {
  const pane = action.closest("main");
  if (!pane) return;
  const observer = new ResizeObserver(() => {
    pane.style.setProperty(
      "--workspace-action-height",
      `${action.offsetHeight}px`,
    );
  });
  observer.observe(action, { box: "border-box" });
  return () => {
    observer.disconnect();
    pane.style.removeProperty("--workspace-action-height");
  };
}
