<script lang="ts">
  import type { CountryCode } from "libphonenumber-js/max";
  import { onDestroy, tick } from "svelte";

  import {
    type AccountCredential,
    checkAccountCredential,
    confirmAccountCode,
    requestAccountCode,
  } from "#lib/api/account-credential.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { SignInPhone } from "$logic/agora/sign-in-phone.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  import {
    normalizeEmail,
    zodEmail,
  } from "../../../../../shared/src/types/zod-email.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import type { AccountSettingsUser } from "./view-types.js";

  let {
    account,
    method,
    countries,
    dir,
    onreturn,
    onattached,
  }: {
    account: Pick<AccountSettingsUser, "userId" | "settingsClient">;
    method: "email" | "phone";
    countries: readonly CountryCode[];
    dir: "ltr" | "rtl";
    onreturn: (fromCode: boolean) => void;
    onattached: (candidate: AccountCredential) => void;
  } = $props();
  const id = $props.id();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  let input = $state("");
  let selected = $state<CountryCode>();
  let candidate = $state.raw<AccountCredential>();
  let visit = $state<string>();
  let busy = $state<"send" | "verify" | "check">();
  let uncertain = $state(false);
  let code = $state("");
  let error = $state("");
  let token = $state<string>();
  let seconds = $state(0);
  let timer: ReturnType<typeof setTimeout>;
  function cooldown(until: string) {
    clearTimeout(timer);
    const deadline = Date.parse(until);
    function update() {
      seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (seconds) timer = setTimeout(update, 1000);
    }
    update();
  }
  onDestroy(() => {
    clearTimeout(timer);
  });
  const codeVisit = $derived(
    visit !== undefined && page.state.accountPhoneCode === visit,
  );
  const activeCandidate = $derived(codeVisit ? candidate : undefined);
  const needsToken = $derived(method === "phone" && !!turnstileSiteKey);

  export function enteringCode() {
    return !!activeCandidate;
  }
  function backFromCode() {
    if (activeCandidate) history.back();
  }
  function edit() {
    candidate = undefined;
    uncertain = false;
    code = "";
    error = "";
  }
  function focusDestination(element: HTMLElement) {
    element
      .querySelector<HTMLElement>('input[type="email"],input[type="tel"]')
      ?.focus({ preventScroll: true });
  }
  function reasonMessage(reason: string) {
    switch (reason) {
      case "wrong_guess":
        return m.auth_wrong_code();
      case "expired_code":
        return m.auth_expired();
      case "throttled":
      case "too_many_wrong_guess":
        return m.auth_throttled();
      case "invalid_phone_number":
        return m.auth_invalid_phone();
      case "restricted_phone_type":
        return m.auth_phone_type_restricted();
      case "unreachable":
        return m.auth_unreachable();
      case "disposable":
        return m.auth_disposable();
      default:
        return m.settings_credential_unavailable();
    }
  }
  async function send(target: AccountCredential, resend = false) {
    if (busy || (needsToken && !token)) return;
    busy = "send";
    error = "";
    try {
      const result = await requestAccountCode({
        client: account.settingsClient,
        expectedUserId: account.userId,
        credential: target,
        resend,
        token,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if ("nextCodeSoonestTime" in result) {
        cooldown(result.nextCodeSoonestTime);
      }
      if (!result.success) {
        error = reasonMessage(result.reason);
        return;
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (!isUncertainWrite(cause)) {
        error = m.auth_request_error();
        return;
      }
      error = m.settings_code_send_uncertain();
    } finally {
      busy = undefined;
    }
    candidate = target;
    uncertain = false;
    code = "";
    if (!resend) {
      const replace = codeVisit;
      visit ??= crypto.randomUUID();
      await goto(page.url.href, {
        shallow: true,
        persistState: !!page.state.participationVisit,
        replace,
        state: { ...page.state, accountPhoneCode: visit },
      });
    }
    await tick();
    document.getElementById(`${id}-code`)?.focus();
  }
  function finish(target: AccountCredential) {
    if (controller.signal.aborted) return;
    onattached(target);
    if (activeCandidate) onreturn(true);
  }
  async function check(target: AccountCredential) {
    const client = account.settingsClient;
    busy = "check";
    try {
      if (
        await readUncachedOutcome({
          signal: controller.signal,
          read: () =>
            checkAccountCredential({
              client,
              expectedUserId: account.userId,
              credential: target,
              signal: controller.signal,
            }),
        })
      )
        finish(target);
      else error = m.settings_change_unconfirmed();
    } catch {
      error = m.settings_change_unconfirmed();
    } finally {
      busy = undefined;
    }
  }
  async function verify(event: SubmitEvent) {
    event.preventDefault();
    const target = activeCandidate;
    if (!target || busy) return;
    if (uncertain) {
      await check(target);
      return;
    }
    if (!/^[0-9]{6}$/.test(code)) return;
    busy = "verify";
    error = "";
    try {
      const result = await confirmAccountCode({
        client: account.settingsClient,
        expectedUserId: account.userId,
        credential: target,
        code: Number(code),
        signal: controller.signal,
      });
      if (!result.success) {
        if ("nextCodeSoonestTime" in result)
          cooldown(result.nextCodeSoonestTime);
        if (result.reason === "already_has_credential") {
          uncertain = true;
          await check(target);
        } else {
          code = "";
          error = reasonMessage(result.reason);
        }
        return;
      }
      finish(target);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (isUncertainWrite(cause)) {
        uncertain = true;
        code = "";
        await check(target);
      } else error = m.auth_request_error();
    } finally {
      busy = undefined;
    }
  }
</script>

{#snippet cancel()}
  <Button
    variant="neutral"
    size="control"
    onclick={() => {
      onreturn(codeVisit);
    }}>{m.project_create_cancel()}</Button
  >
{/snippet}
{#snippet challenge()}
  {#if needsToken && turnstileSiteKey && busy !== "send"}
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      ontoken={(value: string | undefined) => {
        token = value;
      }}
    />
  {/if}
{/snippet}
{#snippet entryActions()}
  {@render challenge()}
  <div class="flex flex-wrap justify-end gap-2">
    {@render cancel()}
    <Button
      variant="solid"
      size="control"
      type="submit"
      loading={busy === "send"}
      disabled={!!busy || seconds > 0 || (needsToken && !token)}
      >{seconds ? m.auth_resend_wait({ seconds }) : m.auth_continue()}</Button
    >
  </div>
{/snippet}
{#if activeCandidate}
  {@const target = activeCandidate}
  <form class="grid min-w-0 grid-cols-1 gap-4" onsubmit={verify}>
    <bdi dir="ltr" class="wrap-anywhere"
      >{target.method === "email"
        ? target.email
        : target.phone.phoneNumber}</bdi
    >
    {#if !uncertain}
      <SixDigitInput
        inputId={`${id}-code`}
        label={m.auth_code_label()}
        autocomplete="one-time-code"
        required
        bind:value={code}
        disabled={!!busy}
      />
      {@render challenge()}
      <Button
        type="button"
        variant="neutral"
        class="h-auto min-h-10 wrap-anywhere whitespace-normal"
        disabled={!!busy || seconds > 0 || (needsToken && !token)}
        onclick={() => send(target, true)}
        >{seconds ? m.auth_resend_wait({ seconds }) : m.auth_resend()}</Button
      >
    {/if}
    <Button
      variant="neutral"
      type="button"
      class="h-auto min-h-10 wrap-anywhere whitespace-normal"
      onclick={backFromCode}
      >{method === "phone"
        ? m.auth_change_phone()
        : m.auth_change_email()}</Button
    >
    <div class="flex flex-wrap justify-end gap-2">
      {@render cancel()}
      <Button
        variant="solid"
        size="control"
        type="submit"
        loading={busy === "verify" || busy === "check"}
        disabled={!!busy || (!uncertain && code.length !== 6)}
        >{uncertain ? m.org_check_again() : m.auth_confirm()}</Button
      >
    </div>
  </form>
{:else if method === "email"}
  <form
    {@attach focusDestination}
    class="grid gap-4"
    onsubmit={(e) => {
      e.preventDefault();
      const value = zodEmail.safeParse(normalizeEmail(input));
      if (value.success) void send({ method, email: value.data });
      else error = m.auth_request_error();
    }}
  >
    <Field
      label={m.auth_email()}
      bind:value={input}
      inputProps={{
        type: "email",
        required: true,
        autocomplete: "off",
        dir: "ltr",
        oninput: edit,
        disabled: !!busy,
      }}
    />
    {@render entryActions()}
  </form>
{:else}
  {#await import("./sign-in-phone-entry.svelte")}
    <p role="status">{m.selector_loading()}</p>
  {:then entry}
    <div {@attach focusDestination}>
      <entry.default
        {dir}
        {countries}
        bind:input
        bind:selected
        busy={!!busy}
        restrictedMessage={m.auth_phone_country_restricted()}
        errorDescriptionId={undefined}
        onedit={edit}
        onsubmit={(phone: SignInPhone) => send({ method: "phone", phone })}
      >
        {@render entryActions()}
      </entry.default>
    </div>
  {/await}
{/if}
{#if error}<p role="alert">{error}</p>{/if}
