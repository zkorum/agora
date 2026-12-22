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
