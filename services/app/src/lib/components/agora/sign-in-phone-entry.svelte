<script lang="ts">
  import {
    type CountryCode,
    getCountryCallingCode,
  } from "libphonenumber-js/max";
  import { onMount, type Snippet } from "svelte";

  import {
    getInternationalPhonePrefix,
    getPreferredPhoneCountry,
    parseSignInPhone,
    type SignInPhone,
  } from "#lib/logic/agora/sign-in-phone.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Combobox from "$ui/shared/combobox.svelte";
  import Field from "$ui/shared/field.svelte";

  let {
    countries,
    busy,
    input = $bindable(""),
    inputId,
    selected = $bindable(),
    dir,
    restrictedMessage,
    errorDescriptionId,
    children,
    onsubmit,
    onedit,
  }: {
    countries: readonly CountryCode[];
    busy: boolean;
    input: string;
    inputId?: string;
    selected: CountryCode | undefined;
    dir: "ltr" | "rtl";
    restrictedMessage: string;
    errorDescriptionId: string | undefined;
    children: Snippet;
    onsubmit: (phone: SignInPhone) => void;
    onedit: () => void;
  } = $props();
  const errorId = $props.id();
  let attempted = $state(false);
  let locales = $state.raw<readonly string[]>([]);
  onMount(() => {
    locales = [...navigator.languages, navigator.language];
  });
  function displayCallingCode(code: string) {
    // Isolate the prefix so RTL labels still display +33, not 33+.
    const prefix = `+${code}`;
    return dir === "rtl"
      ? String.fromCodePoint(0x2066) + prefix + String.fromCodePoint(0x2069)
      : prefix;
  }
  // Keep the draft's country visible if a policy refresh removes it, but
  // don't rebuild and sort every translated option on every phone keystroke.
  const removedCountry = $derived(
    selected && !countries.includes(selected) && input ? selected : undefined,
  );
  const choices = $derived(
    removedCountry ? [...countries, removedCountry] : countries,
  );
  const countryItems = $derived.by(() => {
    const locale = getLocale();
    const names = new Intl.DisplayNames([locale], { type: "region" });
    const collator = new Intl.Collator(locale);
    return choices
      .map((value) => {
        const name = names.of(value) ?? value;
        const prefix = displayCallingCode(getCountryCallingCode(value));
        const flag = String.fromCodePoint(
          ...Array.from(value, (letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
        );
        return {
          value,
          name,
          disabled: value === removedCountry,
          label: `${flag} ${name} (${prefix})`,
          searchText: value,
        };
      })
      .sort((a, b) => collator.compare(a.name, b.name));
  });
  const nationalCountry = $derived.by(() => {
    if (selected && (input || countries.includes(selected))) return selected;
    return getPreferredPhoneCountry({ countries, locales });
  });
  const international = $derived(getInternationalPhonePrefix(input));
  // A browser default or the country of the previous number cannot resolve
  // a shared prefix. Only an explicit selection for this prefix can do that.
  let prefixChoice = $state<CountryCode>();
  const country = $derived.by(() => {
    if (!input.trimStart().startsWith("+")) return nationalCountry;
    if (!international) return undefined;
    if (international.country)
      return countries.includes(international.country)
        ? international.country
        : undefined;
    if (
      prefixChoice &&
      countries.includes(prefixChoice) &&
      getCountryCallingCode(prefixChoice) === international.callingCode
    )
      return prefixChoice;
    return undefined;
  });
  const phone = $derived(parseSignInPhone({ input, country }));
  const validationError = $derived(
    !attempted
      ? undefined
      : !phone
        ? m.auth_invalid_phone()
        : !countries.includes(phone.country)
          ? restrictedMessage
          : undefined,
  );
  function edit() {
    attempted = false;
    onedit();
  }
</script>

<form
  class="
    grid gap-4
    max-md:grid-cols-1
  "
  onsubmit={(event) => {
    event.preventDefault();
    if (busy) return;
    attempted = true;
    if (phone && !validationError) onsubmit(phone);
  }}
>
  <Combobox
    type="single"
    label={m.auth_country()}
    items={countryItems}
    placeholder={international
      ? displayCallingCode(international.callingCode)
      : m.auth_country()}
    {dir}
    disabled={busy}
    value={country}
    onValueChange={(value: CountryCode | undefined) => {
      if (
        value &&
        input.trim().startsWith("+") &&
        value !== country &&
        (international?.country ||
          getCountryCallingCode(value) !== international?.callingCode)
      )
        input = "";
      prefixChoice = input.trimStart().startsWith("+") ? value : undefined;
      selected = value;
      edit();
    }}
  />
  <Field
    label={m.auth_phone()}
    bind:value={
      () => input,
      (value: string) => {
        // Capture the country before replacing the draft. A subsequent policy
        // refresh must not reinterpret national digits with a different prefix.
        selected = country ?? nationalCountry;
        input = value;
        if (
          prefixChoice &&
          (international?.country ||
            international?.callingCode !== getCountryCallingCode(prefixChoice))
        )
          prefixChoice = undefined;
        edit();
      }
    }
    inputProps={{
      id: inputId,
      name: "tel",
      type: "tel",
      dir: "ltr",
      autocomplete: "tel",
      required: true,
      disabled: busy,
      class: "h-14.5",
      "data-step-focus": true,
      "aria-invalid": !!validationError,
      "aria-describedby": validationError ? errorId : errorDescriptionId,
    }}
  />
  {#if validationError}<p
      id={errorId}
      role="alert"
      class="text-sm text-red-darkest"
    >
      {validationError}
    </p>{/if}
  {@render children()}
</form>
