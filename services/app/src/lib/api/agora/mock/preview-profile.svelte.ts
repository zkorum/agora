import type { SignInPhone } from "$logic/agora/sign-in-phone.js";
import type { SpokenLanguagePreferences } from "$logic/agora/spoken-languages.js";

import {
  type SupportedSpokenLanguageCodes,
  ZodSupportedSpokenLanguageCodes,
} from "../../../../../../shared/src/languages.js";
import { defaultPhoneRegistrationCountries } from "../../../../../../shared/src/types/phone-country-policy.js";
import { zodUsername } from "../../../../../../shared/src/types/zod.js";
import {
  normalizeEmail,
  zodEmail,
} from "../../../../../../shared/src/types/zod-email.js";
import { type jamie, previewLanguageStorageKey } from "../preview-account.js";

const languageList = ZodSupportedSpokenLanguageCodes.array().min(1);

/** Account-bound, in-memory only. Store a phone mask, never the number or OTP. */
export function createPreviewProfile({
  username: initialUsername,
  email: initialEmail,
  userId,
  usernameInUse,
}: {
  username: string;
  email: string | undefined;
  userId: typeof jamie.userId;
  usernameInUse: (value: string) => boolean;
}) {
  let username = $state(initialUsername);
  let email = $state(initialEmail);
  let maskedPhone = $state<string>();
  let spoken: readonly SupportedSpokenLanguageCodes[] | undefined;
  function rememberLanguages(languages: SupportedSpokenLanguageCodes[]) {
    spoken = languageList.parse(languages);
    // Display-language changes reload the document, not the preview login.
    try {
      sessionStorage.setItem(previewLanguageStorageKey, JSON.stringify(spoken));
    } catch {
      /* Memory-only fallback. */
    }
    return spoken;
  }
  const spokenLanguages: SpokenLanguagePreferences = {
    userId,
    read({ displayLanguage }) {
      if (!spoken) {
        try {
          const parsed = languageList.safeParse(
            JSON.parse(
              sessionStorage.getItem(previewLanguageStorageKey) ?? "null",
            ),
          );
          if (parsed.success) spoken = parsed.data;
        } catch {
          /* The preview also works without storage. */
        }
        if (!spoken) return rememberLanguages([displayLanguage]);
      }
      return spoken;
    },
    save({ languages }) {
      rememberLanguages(languages);
    },
  };
  return {
    userId,
    get username() {
      return username;
    },
    get email() {
      return email;
    },
    get maskedPhone() {
      return maskedPhone;
    },
    spokenLanguages,
    previewActions: {
      phoneCountries: defaultPhoneRegistrationCountries,
      changeUsername(value: string): "saved" | "invalid" | "taken" {
        if (!zodUsername.safeParse(value).success) return "invalid";
        if (usernameInUse(value)) return "taken";
        username = value;
        return "saved";
      },
      addEmail(value: string) {
        const address = normalizeEmail(value);
        if (email || !zodEmail.safeParse(address).success) return false;
        email = address;
        return true;
      },
      addPhone(phone: SignInPhone) {
        if (
          maskedPhone ||
          !defaultPhoneRegistrationCountries.includes(phone.country)
        )
          return false;
        maskedPhone = `+${phone.defaultCallingCode} ******${phone.phoneNumber.slice(-2)}`;
        return true;
      },
    },
  };
}
