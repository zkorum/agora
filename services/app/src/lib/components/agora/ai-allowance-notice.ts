import * as m from "#lib/paraglide/messages.js";
import { accountSettingsUrl } from "$logic/agora/account-settings-url.js";
import { createDialogHostContext } from "$ui/shared/dialog-views.js";
import { dismissToast, showStatusToast } from "$ui/shared/toast.js";

export const aiUsageDialogHost = createDialogHostContext();

export function aiUsageHref(url: Pick<URL, "href">) {
  return accountSettingsUrl({ url, open: true, action: "ai-usage" }).href;
}

export function showAiNotice({
  id,
  message,
  personal,
}: {
  id: string;
  message: string;
  personal: boolean;
}) {
  showStatusToast({
    id,
    message,
    link: personal
      ? {
          label: m.settings_ai_usage(),
          href: aiUsageHref(new URL(window.location.href)),
        }
      : undefined,
  });
  return () => {
    dismissToast(id);
  };
}
