const participantMotion = `
  motion-safe:transition-[margin-top,padding-top,margin-bottom,padding-bottom]
  motion-safe:duration-200 motion-safe:ease-out
  group-data-restoring/participant:transition-none
  group-has-[[data-participant-sticky]_:focus-visible]/participant:transition-none
  group-data-header-hidden/participant:group-not-has-[[data-participant-sticky]_:is(:focus-visible,[aria-expanded=true],[aria-busy=true])]/participant:[--participant-away:1]
`;

export const participantHeaderMotion = `${participantMotion}
  mt-[calc(-1*var(--participant-away,0)*(var(--header-height,0px)+var(--participant-stack-height,0px)))]
`;

export const participantPaneMotion = `${participantMotion}
  [&>:first-child]:mt-[calc(var(--participant-away,0)*var(--participant-stack-height,0px))]
  [&>:first-child]:[transition:inherit]
`;

export function observeParticipantStickyRow(row: HTMLElement) {
  const shell = row.closest<HTMLElement>("[data-participant-shell]");
  if (!shell) return;
  const measure = () => {
    let height = 0;
    for (const bar of shell.querySelectorAll<HTMLElement>(
      "main [data-participant-sticky]",
    )) {
      if (!bar.offsetHeight) continue;
      const style = getComputedStyle(bar);
      if (style.position === "sticky")
        height = Math.max(
          height,
          (parseFloat(style.top) || 0) + bar.offsetHeight,
        );
    }
    shell.style.setProperty("--participant-stack-height", `${height}px`);
  };
  const observer = new ResizeObserver(measure);
  observer.observe(row, { box: "border-box" });
  return () => {
    observer.disconnect();
    queueMicrotask(measure);
  };
}

export const workspaceActionPlacement = `
  group/workspace
  max-md:[--workspace-action-bottom:calc(15px+env(safe-area-inset-bottom,0px))]
  max-md:has-data-workspace-floating-action:[--workspace-action-height:56px]
  max-md:[--sticky-bottom:calc(var(--workspace-action-height)+8px+var(--workspace-action-bottom))]
  max-md:[--workspace-action-clearance:max(var(--sticky-bottom),64px+var(--workspace-action-bottom))]
  max-md:has-data-workspace-docked-action:not-data-scrolling-away:[--workspace-action-dock:var(--workspace-action-clearance)]
  max-md:has-[[data-workspace-docked-action]_:focus-visible]:[--workspace-action-dock:var(--workspace-action-clearance)]
  max-md:has-[[data-workspace-docked-action]_:focus-visible]:transition-none
  max-md:has-data-workspace-docked-action:mb-(--workspace-action-dock)
  max-md:has-data-workspace-docked-action:motion-safe:transition-[margin-bottom,padding-bottom]
  max-md:has-data-workspace-docked-action:motion-safe:duration-200
  max-md:[--workspace-action-padding:calc(var(--workspace-action-clearance)-var(--workspace-action-dock,0px))]
  max-md:has-data-workspace-floating-action:scroll-pb-(--workspace-action-padding)
`;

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
