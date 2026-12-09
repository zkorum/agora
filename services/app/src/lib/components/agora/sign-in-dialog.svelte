<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { CountryCode } from "libphonenumber-js/min";
  import { onDestroy, tick, untrack } from "svelte";

  import {
    type createConfiguredSessionClient,
    prepareActiveSessionSignIn,
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import {
    checkEmailSignIn,
    requestEmailCode,
    verifyEmailCode,
  } from "#lib/api/email-sign-in.js";
  import {
    phonePolicyOptions,
    requestPhoneCode,
    verifyPhoneCode,
  } from "#lib/api/phone-sign-in.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import type { SignInPhone } from "#lib/logic/agora/sign-in-phone.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import AccountSetup from "./sign-in-account-setup.svelte";
  import type PhoneEntry from "./sign-in-phone-entry.svelte";

  let {
    client,
    opener,
    activeUserId,
    onverifyingchange,
    onerror,
    onclose,
    onpreview,
  }: {
    client: NonNullable<ReturnType<typeof createConfiguredSessionClient>>;
    opener: HTMLElement;
    activeUserId: string | undefined;
    onverifyingchange: (verifying: boolean) => void;
    onerror: (cause: unknown) => void;
    onclose: () => void;
    onpreview?: () => void;
  } = $props();
  type Recipient =
    | { method: "email"; email: string }
    | { method: "phone"; phone: SignInPhone };
  type View =
    | { step: "entry" | "username" | "languages" }
    | { step: "code" | "recover" | "check"; recipient: Recipient };
  let view = $state.raw<View>({ step: "entry" });
  const step = $derived(view.step);
  let intent = $state<"login" | "signup">("login");
  let phoneInput = $state("");
  let phoneCountry = $state<CountryCode>();
  let phonePanel = $state.raw<
    | { status: "loading" | "error" }
    | { status: "ready"; component: typeof PhoneEntry }
  >();
  let token = $state<string>();
  let email = $state("");
  let code = $state("");
  let recovery = $state(false);
  let error = $state("");
  const errorId = $props.id();
  let action = $state<"send" | "verify" | "check">();
  const busy = $derived(action !== undefined);
  let now = $state(Date.now());
  let expires = $state(0);
  const cooldown = $state<Record<Recipient["method"], number>>({
    email: 0,
    phone: 0,
  });
  let confirmedUserId = $state<string>();
  let restartRecipient: string | undefined;
  let expectedUserId: string | undefined;
  const expired = $derived(now >= expires);
  const queryClient = useQueryClient();
  const policy = createQuery(() => phonePolicyOptions({ client }));
  function eligibleCountries(data: typeof policy.data): readonly CountryCode[] {
    if (!data || data.mode === "disabled") return [];
    if (intent === "login") return data.countryPolicy.authenticationCountries;
    return data.mode === "enabled"
      ? data.countryPolicy.registrationCountries
      : [];
  }
  const countries = $derived(eligibleCountries(policy.data));
  const phoneAvailable = $derived(countries.length > 0);
  const methodItems = $derived([
    { value: "email", label: m.email_label() },
    ...(phoneAvailable ? [{ value: "phone", label: m.auth_phone() }] : []),
  ] as const);
  // The entry defaults back to email when the available methods change.
  // A challenge already issued to a recipient does not follow that choice.
  let entryMethod = $derived<Recipient["method"]>(methodItems[0].value);
  const method = $derived(
    "recipient" in view ? view.recipient.method : entryMethod,
  );
  const needsToken = $derived(
    method === "phone" && !!turnstileSiteKey && !token,
  );
  const nextSend = $derived(cooldown[method]);
  const seconds = $derived(Math.max(0, Math.ceil((nextSend - now) / 1000)));
  const countryRestriction = $derived(
    intent === "signup"
      ? m.auth_phone_signup_unavailable()
      : m.auth_phone_country_restricted(),
  );
  function phoneRestriction({
    data,
    phone,
  }: {
    data: typeof policy.data;
    phone: SignInPhone;
  }) {
    if (!data || data.mode === "disabled") return m.auth_phone_unavailable();
    return eligibleCountries(data).includes(phone.country)
      ? undefined
      : countryRestriction;
  }
  const resendRestriction = $derived(
    "recipient" in view && view.recipient.method === "phone"
      ? phoneRestriction({ data: policy.data, phone: view.recipient.phone })
      : undefined,
  );
  const dir = $derived(getTextDirection());
  const titles = {
    entry: () =>
      intent === "login" ? m.app_account_login() : m.auth_create_account(),
    code: m.auth_code_title,
    check: m.auth_session_error,
    recover: m.auth_recover,
    username: m.auth_username_title,
    languages: m.auth_languages,
  };
  let contentRef = $state.raw<HTMLElement | null>(null);
  // The parent clears its opener prop when dismissing this instance.
  const focusOpener = untrack(() => opener);
  const openerContainer = focusOpener.parentElement;
  let mounted = true;
  let timer: number | undefined;
  const open = $derived(
    !(
      activeUserId &&
      action !== "verify" &&
      (step === "entry" || step === "code" || step === "recover")
    ),
  );
  onDestroy(() => {
    mounted = false;
    stopClock();
  });

  function stopClock() {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  }
  function updateClock() {
    stopClock();
    now = Date.now();
    if (step !== "entry" && step !== "code" && step !== "recover") return;
    const deadline = Math.max(
      cooldown.email,
      cooldown.phone,
      step === "code" ? expires : 0,
    );
    if (now >= deadline) return;
    timer = window.setInterval(() => {
      now = Date.now();
      if (now >= deadline) stopClock();
    }, 1000);
  }

  function focusStep() {
    const target = contentRef?.querySelector<HTMLElement>("[data-step-focus]");
    target?.focus({ preventScroll: true });
    return !!target;
  }
  async function go(next: View) {
    if (!mounted) return;
    view = next;
    updateClock();
    action = undefined;
    error = "";
    await tick();
    focusStep();
  }

  function changeMethod(next: Recipient["method"]) {
    if (next === entryMethod) return;
    entryMethod = next;
    error = "";
    token = undefined;
    if (next === "phone" && phonePanel?.status !== "ready")
      void loadPhoneEntry();
  }

  async function loadPhoneEntry() {
    if (phonePanel?.status === "loading") return;
    phonePanel = { status: "loading" };
    try {
      const { default: component } =
        await import("./sign-in-phone-entry.svelte");
      if (mounted) phonePanel = { status: "ready", component };
    } catch {
      if (mounted) phonePanel = { status: "error" };
    }
  }

  async function switchIntent() {
    intent = intent === "login" ? "signup" : "login";
    changeMethod("email");
    error = "";
    await tick();
    focusStep();
  }

  function focusIfUnclaimed(form: HTMLFormElement) {
    // A policy refresh can remove the focused phone control. Don't steal
    // focus from a radio or another control that remained in the dialog.
    if (!busy && document.activeElement === document.body) {
      form.querySelector("input")?.focus({ preventScroll: true });
    }
  }

  function retryPhoneEntry() {
    // Retry disappears while the chunk loads. Keep focus on the selected
    // method rather than letting the dialog trap move it to the close button.
    contentRef
      ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      ?.focus({ preventScroll: true });
    void loadPhoneEntry();
  }

  function destination(recipient: Recipient) {
    return recipient.method === "email"
      ? recipient.email
      : recipient.phone.phoneNumber;
  }
  function canContinueSignIn() {
    return mounted && !activeUserId;
  }
  async function requestCode(recipient: Recipient) {
    if (
      activeUserId ||
      busy ||
      Date.now() < nextSend ||
      needsToken ||
      resendRestriction
    )
      return;
    const resend = step !== "entry";
    const turnstileToken = token;
    action = "send";
    token = undefined;
    error = "";
    try {
      // Only an entry submission may replace a retired key. A resend belongs
      // to the original challenge, but still checks for a changed session.
      const context = { client, queryClient };
      const signedIn = resend
        ? (await readSessionForLogin(context)).kind === "signed-in"
        : (await prepareActiveSessionSignIn(context)) === "already-signed-in";
      if (signedIn || !canContinueSignIn()) {
        if (mounted) onclose();
        return;
      }
      if (recipient.method === "phone") {
        const options = phonePolicyOptions({ client });
        // Join a pending refresh, even when its previous result is still fresh.
        const current = await queryClient.query({
          ...options,
          staleTime:
            policy.isFetching || policy.isError ? 0 : options.staleTime,
        });
        if (!canContinueSignIn()) return;
        const restriction = phoneRestriction({
          data: current,
          phone: recipient.phone,
        });
        if (restriction) {
          error = restriction;
          return;
        }
      }
      const isRequestingNewCode =
        resend || restartRecipient === destination(recipient);
      const result =
        recipient.method === "email"
          ? await requestEmailCode({
              client,
              body: { email: recipient.email, isRequestingNewCode },
            })
          : await requestPhoneCode({
              client,
              body: {
                phoneNumber: recipient.phone.phoneNumber,
                defaultCallingCode: recipient.phone.defaultCallingCode,
                isRequestingNewCode,
              },
              turnstileToken,
            });
      if (!canContinueSignIn()) return;
      if (result.success || result.reason === "throttled") {
        cooldown[recipient.method] = Date.parse(result.nextCodeSoonestTime);
      }
      if (result.success) {
        restartRecipient = undefined;
        expires = Date.parse(result.codeExpiry);
        code = "";
        if (step === "recover") recovery = true;
        await go({ step: "code", recipient });
      } else if (result.reason === "throttled") {
        updateClock();
        error = m.auth_throttled();
      } else {
        if (result.reason === "phone_auth_unavailable") {
          void policy.refetch({ cancelRefetch: false });
          if (!resend) changeMethod("email");
        }
        error = {
          disposable: m.auth_disposable(),
          unreachable: m.auth_unreachable(),
          already_has_credential:
            recipient.method === "phone"
              ? m.auth_has_phone()
              : m.auth_has_email(),
          restricted_phone_type: m.auth_phone_type_restricted(),
          invalid_phone_number: m.auth_invalid_phone(),
          phone_auth_unavailable: m.auth_phone_unavailable(),
        }[result.reason];
      }
    } catch (cause) {
      onerror(cause);
      if (mounted) error = m.auth_request_error();
    } finally {
      if (mounted) action = undefined;
    }
  }

  async function confirm({
    sessionClient,
    userId,
    recipient,
  }: {
    sessionClient: typeof client;
    userId: string;
    recipient: Recipient;
  }) {
    expectedUserId = userId;
    // Re-read the shell's shared status rather than inventing a signed-in
    // identity from an OTP response. A changed device cannot edit this profile.
    try {
      const status = await refreshActiveSession({
        client: sessionClient,
        queryClient,
      });
      if (!mounted) return;
      if (status.kind === "signed-in" && status.userId === userId) {
        confirmedUserId = userId;
        await go({ step: "username" });
        return;
      }
    } catch (cause) {
      onerror(cause);
      // The explicit Retry below checks session status only.
    }
    await go({ step: "check", recipient });
  }

  async function verifyCode() {
    if (
      view.step !== "code" ||
      activeUserId ||
      busy ||
      !/^[0-9]{6}$/.test(code) ||
      Date.now() >= expires
    )
      return;
    const { recipient } = view;
    action = "verify";
    onverifyingchange(true);
    error = "";
    const sessionClient = client;
    try {
      const verification = {
        code: Number(code),
        ...(recovery && { recoverAccount: true }),
      };
      const result =
        recipient.method === "email"
          ? await verifyEmailCode({
              client: sessionClient,
              body: { email: recipient.email, ...verification },
            })
          : await verifyPhoneCode({
              client: sessionClient,
              body: {
                phoneNumber: recipient.phone.phoneNumber,
                defaultCallingCode: recipient.phone.defaultCallingCode,
                ...verification,
              },
            });
      // A completed sign-in still changes the shared session if the user
      // dismissed the dialog while verifying. Its local UI has no work left.
      if (mounted && (result.kind !== "response" || result.response.success)) {
        code = "";
      }
      if (result.kind === "session-restored") {
        await confirm({ sessionClient, recipient, userId: result.userId });
      } else if (result.kind === "unconfirmed") {
        if (mounted) await go({ step: "check", recipient });
        else await refreshActiveSession({ client: sessionClient, queryClient });
      } else if (result.response.success) {
        await confirm({
          sessionClient,
          recipient,
          userId: result.response.userId,
        });
      } else if (mounted) {
        const response = result.response;
        switch (response.reason) {
          case "recovery_required":
            // Fastify consumes even a correct code that requires consent.
            code = "";
            expires = 0;
            await go({ step: "recover", recipient });
            break;
          case "wrong_guess":
            error = m.auth_wrong_code();
            break;
          case "too_many_wrong_guess":
            expires = 0;
            cooldown[recipient.method] = Date.parse(
              response.nextCodeSoonestTime,
            );
            updateClock();
            error = m.auth_throttled();
            break;
          case "expired_code":
            expires = 0;
            break;
          case "already_has_credential":
            error =
              recipient.method === "phone"
                ? m.auth_has_phone()
                : m.auth_has_email();
            expires = 0;
            break;
          case "phone_auth_unavailable":
          case "phone_registration_unavailable":
            void policy.refetch({ cancelRefetch: false });
            changeMethod("email");
            await returnToEntry();
            error =
              response.reason === "phone_auth_unavailable"
                ? m.auth_phone_unavailable()
                : m.auth_phone_signup_unavailable();
            break;
          case "recovery_unavailable":
            error = m.auth_recovery_unavailable();
            expires = 0;
            break;
          case "verification_failed":
            expires = 0;
            error = m.auth_verification_changed();
            break;
        }
      }
    } catch (cause) {
      onerror(cause);
      if (mounted) error = m.auth_request_error();
    } finally {
      onverifyingchange(false);
      if (mounted) action = undefined;
    }
  }

  async function check() {
    if (busy || view.step !== "check") return;
    const { recipient } = view;
    action = "check";
    error = "";
    const sessionClient = client;
    try {
      if (expectedUserId !== undefined) {
        await confirm({ sessionClient, recipient, userId: expectedUserId });
      } else if (recipient.method === "phone") {
        // Phone credentials in status are masked: only confirm that the
        // device has access, never attribute this session to the submitted number.
        const status = await refreshActiveSession({
          client: sessionClient,
          queryClient,
        });
        if (!mounted) return;
        if (status.kind === "signed-in") onclose();
        else error = m.auth_session_error();
      } else {
        const result = await checkEmailSignIn({
          client: sessionClient,
          email: recipient.email,
        });
        if (result.kind === "session-restored")
          await confirm({ sessionClient, recipient, userId: result.userId });
        else if (mounted) error = m.auth_unconfirmed();
      }
    } catch (cause) {
      onerror(cause);
      if (mounted) error = m.auth_session_error();
    } finally {
      if (mounted) action = undefined;
    }
  }

  function returnToEntry() {
    if (view.step === "check") {
      // A lost reply might have consumed the last code. Restart with a new
      // one only when the user explicitly submits the same recipient again.
      restartRecipient = destination(view.recipient);
    }
    recovery = false;
    code = "";
    expires = 0;
    expectedUserId = undefined;
    token = undefined;
    return go({ step: "entry" });
  }
  const backAllowed = $derived(step === "code" || step === "recover");
</script>

{#snippet backButton()}
  <Button
    size="icon"
    variant="neutral"
    aria-label={method === "phone"
      ? m.auth_change_phone()
      : m.auth_change_email()}
    disabled={busy}
    onclick={returnToEntry}><Icon name="back" /></Button
  >
{/snippet}

{#snippet challenge()}
  {#if method === "phone" && !resendRestriction && turnstileSiteKey && action !== "send"}
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      ontoken={(value: string | undefined) => {
        token = value;
      }}
    />
  {/if}
{/snippet}

{#snippet entryControls()}
  {@render challenge()}
  <Button
    variant="solid"
    size="block"
    class="h-12.5 rounded-lg text-base"
    type="submit"
    loading={action === "send"}
    disabled={busy || seconds > 0 || needsToken}>{m.auth_continue()}</Button
  >
{/snippet}

<Dialog
  {open}
  variant="auth"
  bind:contentRef
  {dir}
  title={titles[step]()}
  closeLabel={m.workspace_dialog_close()}
  backAction={backAllowed ? backButton : undefined}
  rootProps={{
    onOpenChange(value) {
      if (!value) onclose();
    },
    onOpenChangeComplete(value) {
      // A background refresh can confirm sign-in before an OTP is submitted.
      if (!value) onclose();
    },
  }}
  contentProps={{
    class: step === "username" ? "md:pb-3" : undefined,
    onOpenAutoFocus(event: Event) {
      if (focusStep()) event.preventDefault();
    },
    onCloseAutoFocus(event: Event) {
      // A successful sign-in replaces the original button with the account menu.
      const target = focusOpener.isConnected
        ? focusOpener
        : openerContainer?.querySelector("button:not(:disabled)");
      if (target instanceof HTMLElement && target.isConnected) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  }}
>
  <div
    class="grid gap-6 text-base text-ink-dark [--field-radius:12px]"
    aria-busy={busy}
  >
    {#if step === "entry"}
      <div class="grid gap-4">
        {#if phoneAvailable}
          <SegmentedControl
            appearance="stretch"
            label={titles.entry()}
            items={methodItems}
            value={entryMethod}
            disabled={busy}
            onchange={(value: string) => {
              if (value === "email" || value === "phone") changeMethod(value);
            }}
          />
        {/if}
        {#if entryMethod === "email"}
          <form
            {@attach focusIfUnclaimed}
            class="grid gap-4"
            onsubmit={(event) => {
              event.preventDefault();
              void requestCode({ method: "email", email });
            }}
          >
            <Field
              label={m.auth_email()}
              placeholder="name@example.com"
              bind:value={email}
              inputProps={{
                type: "email",
                name: "email",
                autocomplete: "email",
                autocapitalize: "none",
                spellcheck: false,
                required: true,
                disabled: busy,
                oninput: () => {
                  error = "";
                },
                class: "h-14.5",
                "data-step-focus": true,
                "aria-describedby": error ? errorId : undefined,
              }}
            />
            {@render entryControls()}
          </form>
        {:else if phonePanel?.status === "ready"}
          <phonePanel.component
            {countries}
            {dir}
            {busy}
            bind:input={phoneInput}
            bind:selected={phoneCountry}
            restrictedMessage={countryRestriction}
            errorDescriptionId={error ? errorId : undefined}
            onedit={() => {
              error = "";
            }}
            onsubmit={(phone: SignInPhone) => {
              void requestCode({ method: "phone", phone });
            }}>{@render entryControls()}</phonePanel.component
          >
        {:else if phonePanel?.status === "error"}
          <p role="alert">{m.auth_phone_unavailable()}</p>
          <Button variant="neutral" onclick={retryPhoneEntry}
            >{m.auth_retry()}</Button
          >
        {:else}
          <p role="status">{m.selector_loading()}</p>
        {/if}
      </div>
      {#if seconds > 0}<p>{m.auth_resend_wait({ seconds })}</p>{/if}
      {#if intent === "login" && onpreview}
        <Button variant="neutral" disabled={busy} onclick={onpreview}
          >{m.auth_preview_jamie()}</Button
        >
      {/if}
      {#if !policy.data && policy.isError}
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="status">{m.auth_phone_unavailable()}</p>
          <Button
            variant="neutral"
            size="sm"
            disabled={policy.isFetching}
            onclick={() => policy.refetch()}
          >
            {m.auth_retry()}
          </Button>
        </div>
      {/if}
      <p class="text-center text-sm">
        {intent === "login"
          ? m.auth_new_to_agora()
          : m.auth_already_have_account()}
        <Button
          variant="unstyled"
          class="
            min-h-8 cursor-pointer rounded-sm font-medium text-primary-base
            underline
            focus-visible:outline-2 focus-visible:outline-primary-base
          "
          disabled={busy}
          onclick={switchIntent}
        >
          {intent === "login" ? m.auth_create_account() : m.app_account_login()}
        </Button>
      </p>
      <p
        class="
          border-t border-sky-lighter pt-4 text-center text-sm text-ink-light
        "
      >
        {m.auth_legal()}
        <a
          class="text-primary-base underline"
          href="https://www.agoracitizen.app/legal/terms/"
          target="_blank"
          rel="noopener noreferrer">{m.settings_terms_of_service()}</a
        >
        {m.auth_and()}
        <a
          class="text-primary-base underline"
          href="https://www.agoracitizen.app/legal/privacy/"
          target="_blank"
          rel="noopener noreferrer">{m.settings_privacy_policy()}</a
        >{m.auth_legal_end()}
      </p>
    {:else if view.step === "code"}
      {@const recipient = view.recipient}
      <p class="leading-relaxed wrap-anywhere">
        {m.auth_code_sent({
          destination: destination(recipient),
        })}
      </p>
      <form
        class="grid gap-4"
        onsubmit={(event) => {
          event.preventDefault();
          void verifyCode();
        }}
      >
        <SixDigitInput
          label={m.auth_code_label()}
          bind:value={code}
          name="code"
          autocomplete="one-time-code"
          required
          disabled={busy || expired}
          onValueChange={() => {
            error = "";
          }}
          data-step-focus
          aria-describedby={error ? errorId : undefined}
        />
        {#if expired && !error}<p role="status" class="text-red-darkest">
            {m.auth_expired()}
          </p>{/if}
        <Button
          size="block"
          variant="solid"
          class="h-12.5 rounded-lg text-base"
          type="submit"
          loading={action === "verify"}
          disabled={busy || expired || !/^[0-9]{6}$/.test(code)}
          >{m.auth_continue()}</Button
        >
      </form>
      {#if seconds === 0}{@render challenge()}{/if}
      <Button
        variant="ghost"
        class="justify-self-end"
        disabled={busy || seconds > 0 || needsToken || !!resendRestriction}
        loading={action === "send"}
        onclick={() => requestCode(recipient)}
        >{seconds ? m.auth_resend_wait({ seconds }) : m.auth_resend()}</Button
      >
    {:else if view.step === "recover"}
      {@const recipient = view.recipient}
      <p tabindex="-1" data-step-focus>{m.auth_recovery_required()}</p>
      <p>{m.auth_recovery_hint()}</p>
      {#if seconds === 0}{@render challenge()}{/if}
      <Button
        size="block"
        class="h-auto min-h-12 whitespace-normal"
        disabled={busy || seconds > 0 || needsToken || !!resendRestriction}
        loading={action === "send"}
        onclick={() => requestCode(recipient)}>{m.auth_consent()}</Button
      >
      {#if seconds}<p>{m.auth_resend_wait({ seconds })}</p>{/if}
    {:else if step === "check"}
      <p tabindex="-1" data-step-focus>{m.auth_unconfirmed()}</p>
      <Button
        size="block"
        disabled={busy}
        loading={action === "check"}
        onclick={check}>{m.auth_retry()}</Button
      >
      {#if !activeUserId}<Button
          variant="quiet"
          disabled={busy}
          onclick={returnToEntry}>{m.auth_start_again()}</Button
        >{/if}
    {:else if confirmedUserId !== undefined && activeUserId === confirmedUserId}
      {#if step === "languages"}
        <AccountSetup
          {client}
          step="languages"
          {dir}
          {onerror}
          ondone={() => go({ step: "username" })}
        />
      {/if}
      <!-- Editing language preferences must neither save nor discard the username draft. -->
      <div hidden={step === "languages"}>
        <AccountSetup
          {client}
          step="username"
          {dir}
          {onerror}
          ondone={onclose}
          onlanguages={() => go({ step: "languages" })}
        />
      </div>
    {:else}
      <p role="status">{m.auth_session_error()}</p>
    {/if}
    {#if resendRestriction && backAllowed && error !== resendRestriction}
      <p role="status">{resendRestriction}</p>
    {/if}
    {#if error}<p id={errorId} role="alert" class="text-sm text-red-darkest">
        {error}
      </p>{/if}
  </div>
</Dialog>
