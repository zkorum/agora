export type AccountAction =
  "username" | "add-email" | "add-phone" | "sessions" | "ai-usage";

interface SettingsLocation {
  searchParams: Pick<URLSearchParams, "get">;
}

export function getAccountAction(url: SettingsLocation) {
  const action = url.searchParams.get("accountAction");
  return isAccountSettingsUrl(url) &&
    (action === "username" ||
      action === "add-email" ||
      action === "add-phone" ||
      action === "ai-usage" ||
      action === "sessions")
    ? action
    : undefined;
}

export function isAccountSettingsUrl(url: SettingsLocation) {
  return url.searchParams.get("settings") === "account";
}

export function accountSettingsUrl({
  url,
  open,
  action,
}: {
  url: Pick<URL, "href">;
  open: boolean;
  action?: AccountAction;
}) {
  const next = new URL(url.href);
  if (open) next.searchParams.set("settings", "account");
  else next.searchParams.delete("settings");
  if (open && action) next.searchParams.set("accountAction", action);
  else next.searchParams.delete("accountAction");
  return next;
}
