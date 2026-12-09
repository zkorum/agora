<script lang="ts">
  import type { CountryCode } from "libphonenumber-js/max";
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { SignInPhone } from "$logic/agora/sign-in-phone.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  let {
    countries,
    dir,
    addPhone,
    onreturn,
  }: {
    countries: readonly CountryCode[];
    dir: "ltr" | "rtl";
    addPhone: (phone: SignInPhone) => boolean;
    onreturn: (fromCode: boolean) => void;
  } = $props();
  const id = $props.id();
  let entry = $state.raw(import("./sign-in-phone-entry.svelte"));
  let input = $state("");
  let country = $state<CountryCode>();
  let candidate = $state.raw<SignInPhone>();
  let visit = $state<string>();
  const codeEntry = $derived(
    visit !== undefined && page.state.accountPhoneCode === visit,
  );
  const verifying = $derived(!!candidate && codeEntry);
  let failed = $state(false);
  let code = $state("");
  async function begin(phone: SignInPhone) {
    candidate = phone;
    code = "";
    failed = false;
    const replace = codeEntry;
    visit ??= crypto.randomUUID();
    await goto(page.url.href, {
      shallow: true,
      // Reuse a Forward entry only from this opening, never one restored
      // without its draft. Back then always leads to the current number form.
      replace,
      state: { ...page.state, accountPhoneCode: visit },
    });
    await tick();
    document.getElementById(`${id}-code`)?.focus();
  }
  function back() {
    if (verifying) history.back();
    else onreturn(codeEntry);
  }
  function verify(event: SubmitEvent) {
    event.preventDefault();
    if (!candidate || !verifying || !/^[0-9]{6}$/.test(code)) return;
    if (addPhone(candidate)) onreturn(true);
    else failed = true;
  }
</script>

{#snippet backButton()}
  <DialogBackButton
    iconOnly
    label={verifying ? m.auth_change_phone() : m.settings_account_details()}
    onclick={back}
  />
{/snippet}

<Dialog
  open
  variant="auth"
  {dir}
  title={m.settings_add_phone()}
  closeLabel={m.workspace_dialog_close()}
  backAction={backButton}
  rootProps={{
    onOpenChange(next) {
      if (!next) onreturn(codeEntry);
    },
  }}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
    },
    onOpenAutoFocus(event: Event) {
      // The lazy-loaded number field focuses itself when it mounts.
      if (document.activeElement?.id === `${id}-phone`) event.preventDefault();
    },
  }}
>
  <div class="grid gap-5">
    {#if verifying && candidate}
      <form class="grid gap-4" onsubmit={verify}>
        <bdi dir="ltr">{candidate.phoneNumber}</bdi>
        <SixDigitInput
          inputId={`${id}-code`}
          label={m.auth_code_label()}
          autocomplete="off"
          bind:value={code}
          required
        />
        {#if failed}<p role="alert">{m.auth_request_error()}</p>{/if}
        <div class="flex flex-wrap justify-end gap-2">
          <Button
            variant="neutral"
            size="control"
            onclick={() => {
              onreturn(true);
            }}>{m.project_create_cancel()}</Button
          >
          <Button
            type="submit"
            variant="solid"
            size="control"
            disabled={code.length !== 6}>{m.auth_confirm()}</Button
          >
        </div>
      </form>
    {:else}
      {#await entry}
        <p role="status">{m.selector_loading()}</p>
      {:then phoneEntry}
        <div
          {@attach (element: HTMLDivElement) => {
            element
              .querySelector<HTMLInputElement>("input[type=tel]")
              ?.focus({ preventScroll: true });
          }}
        >
          <phoneEntry.default
            {countries}
            {dir}
            inputId={`${id}-phone`}
            bind:input
            bind:selected={country}
            busy={false}
            restrictedMessage={m.auth_phone_country_restricted()}
            errorDescriptionId={undefined}
            onedit={() => {
              // Browser Forward must not resurrect verification for the old number.
              candidate = undefined;
              code = "";
              failed = false;
            }}
            onsubmit={begin}
          >
            <div class="flex flex-wrap justify-end gap-2">
              <Button
                variant="neutral"
                size="control"
                onclick={() => {
                  onreturn(codeEntry);
                }}>{m.project_create_cancel()}</Button
              >
              <Button variant="solid" size="control" type="submit"
                >{m.auth_continue()}</Button
              >
            </div>
          </phoneEntry.default>
        </div>
      {:catch}
        <p role="alert">{m.auth_request_error()}</p>
        <Button
          variant="neutral"
          size="control"
          onclick={() => {
            entry = import("./sign-in-phone-entry.svelte");
          }}>{m.auth_retry()}</Button
        >
      {/await}
    {/if}
  </div>
</Dialog>
