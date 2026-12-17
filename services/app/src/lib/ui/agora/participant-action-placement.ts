// Both participant scrollports reserve space for the mobile contribution
// button. Leave the whole area available when contributions are disabled.
export const participantActionPlacement = `
  max-md:[--workspace-action-bottom:calc(15px+env(safe-area-inset-bottom,0px))]
  max-md:[--workspace-action-clearance:calc(64px+var(--workspace-action-bottom))]
  max-md:has-data-workspace-floating-action:scroll-pb-(--workspace-action-clearance)
  max-md:**:data-workspace-floating-action:fixed
  max-md:**:data-workspace-floating-action:inset-e-[15px]
  max-md:**:data-workspace-floating-action:bottom-(--workspace-action-bottom)
  max-md:**:data-workspace-floating-action:z-10
  max-md:**:data-workspace-floating-action:max-w-[calc(100%-30px)]
  max-md:**:data-workspace-floating-action:enabled:not-active:shadow-sm
`;
