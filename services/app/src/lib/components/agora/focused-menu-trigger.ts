export function focusedMenuTrigger(scope: HTMLElement) {
  const menuId = document.activeElement?.closest('[role="menu"]')?.id;
  if (!menuId) return;
  return scope.querySelector<HTMLElement>(
    `[aria-haspopup="menu"][aria-controls="${CSS.escape(menuId)}"]`,
  );
}
