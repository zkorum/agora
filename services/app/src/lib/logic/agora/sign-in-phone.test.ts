import { expect, it } from "vitest";

import {
  getInternationalPhonePrefix,
  getPreferredPhoneCountry,
  parseSignInPhone,
} from "./sign-in-phone.js";

it("uses the first explicit, eligible browser region in preference order", () => {
  const countries = ["US", "TW", "FR"] as const;
  expect(
    getPreferredPhoneCountry({
      locales: ["en", "not_a_locale", "fr-CA", "zh-Hant-TW", "fr-FR"],
      countries,
    }),
  ).toBe("TW");
});

it("does not guess a region or select the first policy entry without a match", () => {
  const locales = ["en", "fr-CA"];
  expect(
    getPreferredPhoneCountry({ locales, countries: ["US", "FR"] }),
  ).toBeUndefined();
  expect(getPreferredPhoneCountry({ locales, countries: [] })).toBeUndefined();
  expect(getPreferredPhoneCountry({ locales: [], countries: ["FR"] })).toBe(
    "FR",
  );
});

it("can validate an international number without assuming a country for national digits", () => {
  expect(
    parseSignInPhone({ input: "+33612345678", country: undefined })?.country,
  ).toBe("FR");
  expect(
    parseSignInPhone({ input: "0612345678", country: undefined }),
  ).toBeUndefined();
});

it("selects Spain for +34 before there is a valid number to submit", () => {
  for (const input of ["+34", "+34122447881"]) {
    expect(getInternationalPhonePrefix(input)).toEqual({
      callingCode: "34",
      country: "ES",
    });
    expect(parseSignInPhone({ input, country: "FR" })).toBeUndefined();
  }
});

it("recognizes shared calling codes without assigning a country prematurely", () => {
  for (const code of ["1", "44"]) {
    expect(getInternationalPhonePrefix(`+${code}`)).toEqual({
      callingCode: code,
      country: undefined,
    });
  }
  expect(getInternationalPhonePrefix("+1 416 555 0123")).toEqual({
    callingCode: "1",
    country: "CA",
  });
});

it("does not infer an international prefix from national digits or an unfinished calling code", () => {
  for (const input of ["416", "+", "+3"])
    expect(getInternationalPhonePrefix(input)).toBeUndefined();
});

it("uses the number's country rather than the picker's default for an international number", () => {
  const expected = {
    country: "FR",
    defaultCallingCode: "33",
    phoneNumber: "+33612345678",
  };
  expect(parseSignInPhone({ input: "06 12 34 56 78", country: "FR" })).toEqual(
    expected,
  );
  expect(
    parseSignInPhone({ input: "+33 6 12 34 56 78", country: "US" }),
  ).toEqual(expected);
  expect(
    parseSignInPhone({ input: "+33612345678 ext. 2", country: "FR" }),
  ).toBeUndefined();
});

it("rejects a valid toll-free number that cannot be used for phone verification", () => {
  expect(
    parseSignInPhone({ input: "+33 800 12 34 56", country: "US" }),
  ).toBeUndefined();
});

it("keeps the destination country distinct when countries share a dialing code", () => {
  expect(
    parseSignInPhone({ input: "+1 (416) 555-0123", country: "US" }),
  ).toEqual({
    country: "CA",
    defaultCallingCode: "1",
    phoneNumber: "+14165550123",
  });
});
