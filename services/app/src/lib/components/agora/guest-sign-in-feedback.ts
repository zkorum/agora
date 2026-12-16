import * as m from "#lib/paraglide/messages.js";
import { showSuccessToast } from "$ui/shared/toast.js";

export function showGuestSignInSuccess(outcome: "merged" | "deleted") {
  showSuccessToast({
    id: "guest-sign-in",
    message:
      outcome === "merged"
        ? m.auth_guest_merged_done()
        : m.auth_guest_deleted_done(),
  });
}
