// Both participant scrollports reserve space for the mobile contribution
// button. Leave the whole area available when contributions are disabled.
export const participantActionPlacement = `
  max-md:[--workspace-action-bottom:calc(15px+env(safe-area-inset-bottom,0px))]
  max-md:has-data-workspace-floating-action:[--workspace-action-height:56px]
  max-md:[--sticky-bottom:calc(var(--workspace-action-height)+8px+var(--workspace-action-bottom))]
  max-md:[--workspace-action-clearance:max(var(--sticky-bottom),64px+var(--workspace-action-bottom))]
  max-md:has-data-workspace-floating-action:scroll-pb-(--workspace-action-clearance)
  max-md:**:data-workspace-floating-action:fixed
  max-md:**:data-workspace-floating-action:inset-e-[15px]
  max-md:**:data-workspace-floating-action:bottom-(--workspace-action-bottom)
  max-md:**:data-workspace-floating-action:z-10
  max-md:**:data-workspace-floating-action:max-w-[calc(100%-30px)]
  max-md:**:data-workspace-floating-action:enabled:not-active:shadow-sm
`;

export function observeFloatingAction(button: HTMLElement) {
  const pane = button.closest("main");
  if (!pane) return;
  const observer = new ResizeObserver(() => {
    pane.style.setProperty(
      "--workspace-action-height",
      `${button.offsetHeight}px`,
    );
  });
  observer.observe(button, { box: "border-box" });
  return () => {
    observer.disconnect();
    pane.style.removeProperty("--workspace-action-height");
  };
}
