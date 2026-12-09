<script lang="ts">
  import { onMount } from "svelte";

  import { accountSetup } from "#lib/api/account-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { getSpokenLanguageItems } from "$logic/agora/spoken-languages.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Field from "$ui/shared/field.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import { type SupportedSpokenLanguageCodes } from "../../../../../shared/src/languages.js";
  import {
    MAX_LENGTH_USERNAME,
    MIN_LENGTH_USERNAME,
  } from "../../../../../shared/src/shared.js";

  let {
    client,
    step,
    dir,
    ondone,
    onerror,
    onlanguages,
  }: {
    client: Parameters<typeof accountSetup>[0]["client"];
    dir: "ltr" | "rtl";
    ondone: () => void;
    onerror: (cause: unknown) => void;
  } & (
    | { step: "username"; onlanguages: () => void }
    | { step: "languages"; onlanguages?: never }
  ) = $props();
  let username = $state("");
  let currentUsername: string | undefined;
  let announceSuggestion = $state(false);
  let spokenLanguages = $state<SupportedSpokenLanguageCodes[]>([]);
  let loaded = $state(false);
  let action = $state<"load" | "suggest" | "submit">();
  const busy = $derived(action !== undefined);
  const errorId = $props.id();
  let error = $state<"request" | "preferences" | "username-taken">();
  const errorMessages = {
    request: m.auth_request_error,
    preferences: m.auth_preferences_error,
    "username-taken": m.auth_username_taken,
  };
  const lifetime = new AbortController();
  const api = $derived(
    accountSetup({
      client,
      signal: lifetime.signal,
      currentDisplayLanguage: displayLanguageCode(getLocale()),
    }),
  );
  const languageItems = $derived(getSpokenLanguageItems(getLocale()));
  async function load() {
    if (busy) return;
    action = "load";
    error = undefined;
    try {
      if (step === "username") {
        currentUsername = await api.readUsername();
        username = currentUsername;
      } else {
        spokenLanguages = await api.readLanguages();
      }
      loaded = true;
    } catch (cause) {
      onerror(cause);
      error = step === "languages" ? "preferences" : "request";
    } finally {
      action = undefined;
    }
  }
  onMount(() => {
    void load();
    return () => {
      lifetime.abort();
    };
  });

  async function suggest() {
    if (busy || !loaded) return;
    action = "suggest";
    error = undefined;
    announceSuggestion = false;
    try {
      username = await api.suggestUsername();
      announceSuggestion = true;
    } catch (cause) {
      onerror(cause);
      error = "request";
    } finally {
      action = undefined;
    }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !loaded) return;
    action = "submit";
    error = undefined;
    try {
      if (step === "username" && username !== currentUsername) {
        if ((await api.saveUsername(username)) === "taken") {
          error = "username-taken";
          return;
        }
      } else if (step === "languages") {
        await api.saveLanguages(spokenLanguages);
      }
      if (!lifetime.signal.aborted) ondone();
    } catch (cause) {
      onerror(cause);
      error = "request";
    } finally {
      action = undefined;
    }
  }
</script>

<form class="grid gap-4" onsubmit={submit}>
  {#if step === "username"}
    <p class="mb-2 leading-relaxed" data-step-focus tabindex="-1">
      {m.auth_username_hint()}
    </p>
  {:else}
    <p data-step-focus tabindex="-1">{m.auth_languages_hint()}</p>
  {/if}
  {#if !loaded && !error}
    <div role="status" class="grid min-h-14.5 place-items-center">
      <Spinner /><span class="sr-only"
        >{step === "username"
          ? m.auth_username_loading()
          : m.selector_loading()}</span
      >
    </div>
  {:else if step === "username"}
    <div class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <Field
        label={m.settings_username()}
        bind:value={username}
        inputProps={{
          name: "username",
          autocomplete: "username",
          autocapitalize: "none",
          spellcheck: false,
          required: true,
          minlength: MIN_LENGTH_USERNAME,
          maxlength: MAX_LENGTH_USERNAME,
          pattern: "[a-z0-9_]+",
          disabled: !loaded || busy,
          "aria-invalid": error === "username-taken",
          "aria-describedby": error ? errorId : undefined,
          class: "h-14.5",
          oninput: () => {
            announceSuggestion = false;
            error = undefined;
          },
        }}
      />
      <Button
        variant="neutral"
        size="icon"
        class="h-14.5 w-13.5 rounded-xl"
        aria-label={m.auth_suggest()}
        title={m.auth_suggest()}
        disabled={!loaded || action === "submit"}
        aria-disabled={action === "suggest" || undefined}
        aria-busy={action === "suggest"}
        onclick={suggest}
      >
        {#if action === "suggest"}<Spinner />{:else}
          <span class="icon-[lucide--shuffle] size-5" aria-hidden="true"></span>
        {/if}
      </Button>
    </div>
    <p role="status" class="sr-only">
      {#if announceSuggestion}{m.settings_username()}: {username}{/if}
    </p>
  {:else}
    <Combobox
      type="multiple"
      label={m.auth_languages()}
      placeholder={m.auth_languages()}
      {dir}
      items={languageItems}
      bind:value={spokenLanguages}
      disabled={!loaded || busy}
      inputProps={{ "aria-describedby": error ? errorId : undefined }}
    />
  {/if}
  {#if error}<p id={errorId} role="alert" class="text-sm text-red-darkest">
      {errorMessages[error]()}
    </p>{/if}
  {#if !loaded && error}
    <Button variant="neutral" onclick={load}>{m.auth_retry()}</Button>
  {/if}
  <Button
    size="block"
    variant="solid"
    class="h-12.5 rounded-lg text-base"
    type="submit"
    loading={action === "submit"}
    disabled={!loaded ||
      busy ||
      (step === "languages" && !spokenLanguages.length)}
  >
    {step === "username" ? m.auth_confirm() : m.conversation_settings_save()}
  </Button>
  {#if step === "languages"}
    <Button variant="quiet" disabled={action === "submit"} onclick={ondone}
      >{m.auth_skip()}</Button
    >
  {:else}
    <Button
      variant="ghost"
      size="sm"
      class="
        justify-self-center
        md:-mt-2 md:h-7
      "
      disabled={!loaded || busy}
      onclick={onlanguages}>{m.auth_languages()}</Button
    >
  {/if}
</form>
