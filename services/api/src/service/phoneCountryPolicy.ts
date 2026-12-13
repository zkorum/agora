import {
    getCountryPhoneAuthMode,
    type PhoneCountry,
    type PhoneCountryPolicy,
} from "@/shared/types/phone-country-policy.js";
import type { PhoneAuth } from "./auth.js";

export function resolveCountryPhoneAuth({
    phoneAuth,
    country,
    policy,
}: {
    phoneAuth: PhoneAuth;
    country: PhoneCountry | undefined;
    policy: PhoneCountryPolicy;
}): PhoneAuth {
    if (phoneAuth.mode === "disabled") return phoneAuth;
    const mode = getCountryPhoneAuthMode({
        mode: phoneAuth.mode,
        country,
        policy,
    });
    return mode === "disabled" ? { mode } : { ...phoneAuth, mode };
}
