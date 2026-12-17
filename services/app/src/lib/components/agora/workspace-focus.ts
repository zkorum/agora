// Rotation can hide the original control without unmounting it. Resolve the
// visible counterpart at dismissal, not when the dialog opens.
export function workspaceFocusTarget({
  opener,
  fallback,
}: {
  opener: HTMLElement;
  fallback: "settings" | "account";
}) {
  if (opener.getClientRects().length && !opener.matches(":disabled"))
    return opener;

  const selector =
    fallback === "settings"
      ? "button[data-workspace-settings-control]:enabled"
      : "button[data-workspace-account-control]:enabled";
  return (
    Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find(
      (button) => button.getClientRects().length > 0,
    ) ?? document.getElementById("main-content")
  );
}
