import * as m from "#lib/paraglide/messages.js";

export function signInEntry(isGuest: boolean) {
  return isGuest
    ? { label: m.app_account_link_guest(), hint: m.auth_guest_link_hint() }
    : { label: m.app_account_login(), hint: undefined };
}
