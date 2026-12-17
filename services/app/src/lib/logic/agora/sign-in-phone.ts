import {
  AsYouType,
  type CountryCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";

import { isPhoneNumberTypeSupported } from "../../../../../shared-app-api/src/phone.js";

export function getPreferredPhoneCountry({
  locales,
  countries,
}: {
  locales: readonly string[];
  countries: readonly CountryCode[];
}): CountryCode | undefined {
  if (countries.length <= 1) return countries[0];
  for (const locale of locales) {
    try {
      // A language alone (e.g. "en") does not identify a phone country.
      const { region } = new Intl.Locale(locale);
      const match = countries.find((country) => country === region);
      if (match) return match;
    } catch {
      // Ignore a malformed preference without discarding the remaining ones.
    }
  }
  return undefined;
}

/** Identify the prefix globally; eligibility and SMS validation are separate. */
export function getInternationalPhonePrefix(input: string) {
  const text = input.trimStart();
  if (!text.startsWith("+")) return undefined;
  const prefix = new AsYouType();
  prefix.input(text);
  const callingCode = prefix.getCallingCode();
  return callingCode
    ? { callingCode, country: prefix.getCountry() }
    : undefined;
}

export function parseSignInPhone({
  input,
  country,
}: {
  input: string;
  country: CountryCode | undefined;
}) {
  const parsed = parsePhoneNumberFromString(input.trim(), {
    defaultCountry: country,
    extract: false,
  });
  if (
    !parsed?.country ||
    parsed.ext ||
    !parsed.isValid() ||
    !isPhoneNumberTypeSupported(parsed.getType())
  )
    return undefined;
  return {
    phoneNumber: parsed.number,
    defaultCallingCode: parsed.countryCallingCode,
    country: parsed.country,
  };
}

export type SignInPhone = NonNullable<ReturnType<typeof parseSignInPhone>>;
