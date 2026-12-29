<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { CountryCode } from "libphonenumber-js/min";
  import { onDestroy, onMount, tick, untrack } from "svelte";

  import {
    activeSessionOptions,
    type createConfiguredSessionClient,
    prepareActiveSessionSignIn,
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import {
    checkEmailSignIn,
    requestEmailCode,
  } from "#lib/api/email-sign-in.js";
  import {
    phonePolicyOptions,
    requestPhoneCode,
  } from "#lib/api/phone-sign-in.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import {
    decideGuestSignIn,
    guestOutcomeOptions,
    signupOutcomeOptions,
    storePendingSignup,
    verifySignInCode,
  } from "#lib/api/signup.js";
  import type { SignInPhone } from "#lib/logic/agora/sign-in-phone.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, localizeHref } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import { signInEntry } from "$ui/agora/sign-in-entry.js";
  import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import Field from "$ui/shared/field.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  import { showGuestSignInSuccess } from "./guest-sign-in-feedback.js";
  import { manageRoute } from "./management-navigation.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import AccountSetup from "./sign-in-account-setup.svelte";
  import type PhoneEntry from "./sign-in-phone-entry.svelte";
  import { workspaceFocusTarget } from "./workspace-focus.js";

  let {
    client,
    opener,
    initialIntent = "login",
    returnTo,
    activeUserId,
    participationVisit: initialParticipationVisit,
    resumeGuestAttempt,
    onverifyingchange,
    onerror,
    onclose,
    onauthenticated,
  }: {
    client: NonNullable<ReturnType<typeof createConfiguredSessionClient>>;
    opener: HTMLElement;
    initialIntent?: "login" | "signup";
    returnTo: WorkspaceLoginTarget["returnTo"];
    activeUserId: string | undefined;
    participationVisit?: string;
    resumeGuestAttempt?: string;
    onverifyingchange: (verifying: boolean) => void;
    onerror: (cause: unknown) => void;
    onclose: () => void;
    onauthenticated: (result: {
      userId: string;
      projectSlugId?: string;
    }) => void;
  } = $props();
  const drafts = getStatementDraftSession();
  const session = getProjectManagementSession();
  const loginEntry = $derived(signInEntry(session.isGuest));
  type Recipient =
    | { method: "email"; email: string }
    | { method: "phone"; phone: SignInPhone };
  type View =
    | { step: "entry" | "username" | "languages" | "guest" }
    | { step: "code" | "check"; recipient: Recipient };
  let view = $state.raw<View>({ step: "entry" });
  const step = $derived(view.step);
  const participationVisit = untrack(() => initialParticipationVisit);
  let participationChallenge: { id: string; recipient: Recipient } | undefined;
  let intent = $state(untrack(() => initialIntent));
  let phoneInput = $state("");
  let phoneCountry = $state<CountryCode>();
  let phonePanel = $state.raw<
    | { status: "loading" | "error" }
    | { status: "ready"; component: typeof PhoneEntry }
  >();
  let token = $state<string>();
  let email = $state("");
  let code = $state("");
  let error = $state("");
  const errorId = $props.id();
  const phoneEntryErrorId = `${errorId}-phone-entry`;
  const phonePolicyErrorId = `${errorId}-phone-policy`;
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
  let attemptId = $state<string>();
  const expired = $derived(now >= expires);
  const queryClient = useQueryClient();
  type GuestResult = NonNullable<Awaited<ReturnType<typeof decideGuestSignIn>>>;
  let guestResult = $state.raw<GuestResult>();
  let dismissGuestLocally = $state(false);
  let restoreDrafts: ReturnType<typeof drafts.captureMerge>;
  let confirmDelete = $state(false);
  const categories = {
    votes: m.auth_guest_votes,
    statements: m.auth_guest_statements,
    submissions: m.auth_guest_submissions,
    comparisons: m.auth_guest_comparisons,
    gathering: m.auth_guest_gathering,
    qv: m.auth_guest_qv,
    surveys: m.auth_guest_surveys,
  };
  onMount(() => {
    if (resumeGuestAttempt) {
      attemptId = resumeGuestAttempt;
      void reviewGuest();
    }
  });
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
  function entryTitle() {
    return intent === "signup" ? m.auth_create_account() : loginEntry.label;
  }
  const titles = {
    entry: entryTitle,
    code: m.auth_code_title,
    guest: m.auth_guest_title,
    check: entryTitle,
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
      (step === "entry" || step === "code")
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
    if (step !== "entry" && step !== "code") return;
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

  function editRecipient() {
    participationChallenge = undefined;
    expires = 0;
    error = "";
  }

  function changeMethod(next: Recipient["method"]) {
    if (next === entryMethod) return;
    entryMethod = next;
    editRecipient();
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
    editRecipient();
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
    return (
      mounted &&
      !activeUserId &&
      (!participationVisit ||
        page.state.participationVisit === participationVisit)
    );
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
        if (participationVisit && !resend) {
          const id = crypto.randomUUID();
          await goto((page.shallow?.url ?? page.url).href, {
            shallow: true,
            persistState: true,
            state: { ...page.state, participationCode: id },
          });
          if (!canContinueSignIn() || page.state.participationCode !== id)
            return;
          participationChallenge = { id, recipient };
        }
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
        if (await finish({ sessionClient, userId })) return;
      }
    } catch (cause) {
      onerror(cause);
    }
    if (view.step !== "check") await go({ step: "check", recipient });
  }

  async function finish({
    sessionClient,
    userId,
    uncertainEmail,
  }: {
    sessionClient: typeof client;
    userId: string;
    uncertainEmail?: string;
  }) {
    if (!attemptId) return false;
    const result = await queryClient.query(
      signupOutcomeOptions({
        client: sessionClient,
        userId,
        attemptId,
      }),
    );
    if (!mounted || activeUserId !== userId) return false;
    if (result.kind === "no-signup" && uncertainEmail !== undefined) {
      const session = await checkEmailSignIn({
        client: sessionClient,
        email: uncertainEmail,
      });
      if (
        !isCurrentDialog(userId) ||
        session.kind !== "session-restored" ||
        session.userId !== userId
      )
        return false;
    }
    if (result.kind === "signup" && result.userId !== userId) return false;
    storePendingSignup(undefined);
    if (result.kind === "signup") {
      if (!result.usernameConfirmed) {
        confirmedUserId = userId;
        await go({ step: "username" });
      }
      if (isCurrentDialog(userId)) {
        onauthenticated(result);
        if (result.usernameConfirmed) onclose();
      }
    } else {
      onauthenticated({ userId });
      onclose();
    }
    return true;
  }

  function isCurrentDialog(userId: string) {
    return mounted && activeUserId === userId;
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
    const guest = drafts.guestUserId;
    onverifyingchange(true);
    error = "";
    const sessionClient = client;
    attemptId = crypto.randomUUID();
    restoreDrafts = undefined;
    storePendingSignup({
      attemptId,
      visit: page.url.href,
      returnTo,
      guestUserId: guest,
    });
    try {
      const verification = {
        attemptId,
        code: Number(code),
      };
      const response = await verifySignInCode({
        client: sessionClient,
        body:
          recipient.method === "email"
            ? { method: "email", email: recipient.email, ...verification }
            : {
                method: "phone",
                phoneNumber: recipient.phone.phoneNumber,
                defaultCallingCode: recipient.phone.defaultCallingCode,
                ...verification,
              },
      });
      if (!response) {
        code = "";
        if (mounted) {
          await go({ step: "check", recipient });
          await check();
        } else
          await refreshActiveSession({ client: sessionClient, queryClient });
        return;
      }
      // A completed sign-in still changes the shared session if the user
      // dismissed the dialog while verifying. Its local UI has no work left.
      if (mounted && response.success) {
        code = "";
      }
      if (response.success) {
        await confirm({
          sessionClient,
          recipient,
          userId: response.userId,
        });
      } else if (mounted) {
        if (response.reason !== "guest_review") storePendingSignup(undefined);
        switch (response.reason) {
          case "guest_review":
            code = "";
            attemptId = response.attemptId;
            await reviewGuest();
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
          case "verification_failed":
            expires = 0;
            error = m.auth_verification_changed();
            break;
        }
      }
    } catch (cause) {
      onerror(cause);
      if (mounted) {
        storePendingSignup(undefined);
        error = m.auth_request_error();
      }
    } finally {
      onverifyingchange(false);
      if (mounted) action = undefined;
    }
  }

  async function reviewGuest(decision?: "merge" | "delete" | "cancel") {
    if (!attemptId) return;
    const previous = guestResult;
    const id = attemptId;
    if (busy && (decision || view.step === "guest")) return;
    if (decision) dismissGuestLocally = decision === "cancel";
    action = "verify";
    onverifyingchange(true);
    error = "";
    confirmDelete = false;
    view = { step: "guest" };
    stopClock();
    try {
      if (!decision && !drafts.guestUserId && !activeUserId) {
        // A first guest action in another tab can race the OTP challenge.
        // Discover the actor before allowing a decision or capturing drafts.
        await queryClient.query({
          ...activeSessionOptions({ client }),
          staleTime: 0,
        });
        if (!mounted) return;
      }
      let result: GuestResult | undefined;
      if (decision === "cancel") {
        result = await decideGuestSignIn({
          client,
          body: { attemptId: id, action: "cancel" },
        });
      } else if (decision && previous?.kind === "review") {
        restoreDrafts =
          decision === "merge" ? drafts.captureMerge() : undefined;
        result = await decideGuestSignIn({
          client,
          body: { attemptId: id, action: decision, review: previous.review },
        });
      }
      result ??= await queryClient.query(
        guestOutcomeOptions({ client, attemptId: id }),
      );
      if (result.kind === "unavailable") {
        dismissGuestLocally = true;
        restoreDrafts = undefined;
        const status = await refreshActiveSession({ client, queryClient });
        if (!mounted) return;
        if (status.kind === "signed-in" && session.userId === status.userId) {
          storePendingSignup(undefined);
          onclose();
          return;
        }
      }
      if (result.kind === "merged" || result.kind === "deleted") {
        const status = await refreshActiveSession({ client, queryClient });
        if (
          status.kind !== "signed-in" ||
          status.userId !== result.userId ||
          session.userId !== result.userId
        ) {
          if (mounted) guestResult = { kind: "unavailable" };
          return;
        }
        if (result.kind === "merged") restoreDrafts?.(result);
        showGuestSignInSuccess(result.kind);
        if (!mounted) return;
        storePendingSignup(undefined);
        onauthenticated({ userId: result.userId });
        onclose();
        return;
      }
      if (!mounted) return;
      if (result.kind === "cancelled") {
        storePendingSignup(undefined);
        onclose();
        return;
      }
      if (result.kind === "review" || result.kind === "settling")
        rememberGuestReview(id);
      guestResult = result;
      if (decision === "cancel" && result.kind !== "unavailable") {
        error = m.auth_request_error();
      } else if (decision && result.kind === "review")
        error = m.auth_guest_changed();
    } catch (cause) {
      onerror(cause);
      if (!mounted) return;
      guestResult = undefined;
      error = m.auth_unconfirmed();
    } finally {
      onverifyingchange(false);
      if (mounted) {
        action = undefined;
        await tick();
        focusStep();
      }
    }
  }

  function rememberGuestReview(id: string) {
    if (!drafts.guestUserId) return;
    storePendingSignup({
      attemptId: id,
      guestUserId: drafts.guestUserId,
      visit: page.url.href,
      returnTo,
    });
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
      } else {
        const status = await refreshActiveSession({
          client: sessionClient,
          queryClient,
        });
        if (!mounted) return;
        if (status.kind === "guest" && attemptId) {
          const outcome = await queryClient.query(
            guestOutcomeOptions({ client, attemptId }),
          );
          if (!canContinueSignIn() || drafts.guestUserId !== status.userId)
            return;
          if (outcome.kind === "review" || outcome.kind === "settling") {
            rememberGuestReview(attemptId);
            guestResult = outcome;
            await go({ step: "guest" });
            return;
          }
        }
        if (status.kind !== "signed-in") return;
        await finish({
          sessionClient,
          userId: status.userId,
          uncertainEmail:
            recipient.method === "email" ? recipient.email : undefined,
        });
      }
    } catch (cause) {
      onerror(cause);
    } finally {
      if (mounted) action = undefined;
    }
  }

  function returnToEntry() {
    participationChallenge = undefined;
    expires = 0;
    return showEntry();
  }

  function showEntry() {
    dismissGuestLocally = false;
    storePendingSignup(undefined);
    if (view.step === "check") {
      // A lost reply might have consumed the last code. Restart with a new
      // one only when the user explicitly submits the same recipient again.
      restartRecipient = destination(view.recipient);
    }
    code = "";
    expectedUserId = undefined;
    token = undefined;
    return go({ step: "entry" });
  }

  function back() {
    if (busy) return;
    if (confirmDelete) void showDeleteConfirmation(false);
    else if (participationChallenge) history.back();
    else void showEntry();
  }

  function resumeCode(recipient: Recipient) {
    if (
      !canContinueSignIn() ||
      busy ||
      !expires ||
      recipient.method !== entryMethod
    )
      return;
    void go({ step: "code", recipient });
  }

  // Shallow Back/Forward updates page.state without running afterNavigate.
  // Let verification settle first: a lost reply or guest review owns its view.
  function observeParticipationCode() {
    if (!participationVisit || !canContinueSignIn() || busy) return;
    const id = page.state.participationCode;
    if (step === "code" && !id) {
      void untrack(showEntry);
    } else if (step === "entry" && id) {
      const challenge = participationChallenge;
      if (challenge?.id !== id || challenge.recipient.method !== entryMethod) {
        // Forward after editing the address cannot revive the old challenge.
        history.back();
        return;
      }
      void untrack(() => go({ step: "code", recipient: challenge.recipient }));
    }
  }
  $effect(observeParticipationCode);

  const backLabel = $derived(
    confirmDelete
      ? m.auth_guest_title()
      : method === "phone"
        ? m.auth_change_phone()
        : m.auth_change_email(),
  );
  const routedCode = $derived(!!participationVisit && step === "code");
  const reviewingGuest = $derived(step === "guest" && busy);

  function setOpen(value: boolean) {
    if (value || reviewingGuest) return;
    if (
      step === "guest" &&
      guestResult?.kind !== "unavailable" &&
      !dismissGuestLocally
    ) {
      void reviewGuest("cancel");
    } else onclose();
  }

  async function showDeleteConfirmation(value: boolean) {
    confirmDelete = value;
    await tick();
    focusStep();
  }
</script>

{#snippet backButton()}
  <DialogBackButton label={backLabel} disabled={busy} onclick={back} />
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
    class="
      h-12.5 rounded-lg text-base
      max-md:h-auto max-md:min-h-12.5 max-md:px-[min(2rem,8%)]
      max-md:whitespace-normal
    "
    type="submit"
    loading={action === "send"}
    disabled={busy || seconds > 0 || needsToken}>{m.auth_continue()}</Button
  >
{/snippet}

<Dialog
  bind:open={() => open, setOpen}
  variant="auth"
  bind:contentRef
  {dir}
  title={confirmDelete ? m.auth_guest_delete() : titles[step]()}
  closeLabel={m.workspace_dialog_close()}
  closeDisabled={reviewingGuest ||
    (page.route.id === manageRoute &&
      (action === "verify" || action === "check"))}
  backAction={routedCode
    ? backButton
    : view.step === "code" || confirmDelete
      ? {
          label: backLabel,
          guarded: () => busy,
          dismiss: back,
          reopen:
            view.step === "code"
              ? resumeCode.bind(undefined, view.recipient)
              : undefined,
        }
      : undefined}
  rootProps={{
    onOpenChangeComplete(value) {
      if (!value && !open) onclose();
    },
  }}
  contentProps={{
    class: step === "username" ? "md:pb-3" : undefined,
    escapeKeydownBehavior: reviewingGuest ? "ignore" : "close",
    interactOutsideBehavior: reviewingGuest ? "ignore" : "close",
    onEscapeKeydown(event: KeyboardEvent) {
      if (!routedCode) return;
      event.preventDefault();
      back();
    },
    onOpenAutoFocus(event: Event) {
      if (focusStep()) event.preventDefault();
    },
    onCloseAutoFocus(event: Event) {
      // A successful sign-in replaces the original button with the account menu.
      const control = focusOpener.isConnected
        ? focusOpener
        : openerContainer?.querySelector<HTMLButtonElement>("button:enabled");
      if (!control?.isConnected) return;
      const target = workspaceFocusTarget({
        opener: control,
        fallback: "account",
      });
      if (target) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  }}
>
  <div
    class="
      grid gap-6 text-base text-ink-dark [--field-radius:12px]
      max-md:grid-cols-1 max-md:wrap-anywhere
    "
    aria-busy={busy}
  >
    {#if step === "entry"}
      <div
        class="
          grid gap-4
          max-md:grid-cols-1
        "
      >
        {#if loginEntry.hint}
          <p class="text-center text-sm text-ink-light">
            {loginEntry.hint}
          </p>
        {/if}
        {#if phoneAvailable}
          <SegmentedControl
            appearance="stretch"
            rootProps={{ class: "max-md:[&_button]:min-w-0" }}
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
            class="
              grid gap-4
              max-md:grid-cols-1
            "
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
                oninput: editRecipient,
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
            onedit={editRecipient}
            onsubmit={(phone: SignInPhone) => {
              void requestCode({ method: "phone", phone });
            }}>{@render entryControls()}</phonePanel.component
          >
        {:else if phonePanel?.status === "error"}
          <p id={phoneEntryErrorId} role="alert"
            >{m.auth_phone_entry_load_failed()}</p
          >
          <Button
            variant="neutral"
            aria-describedby={phoneEntryErrorId}
            onclick={retryPhoneEntry}>{m.auth_retry()}</Button
          >
        {:else}
          <p role="status">{m.selector_loading()}</p>
        {/if}
      </div>
      {#if seconds > 0}<p>{m.auth_resend_wait({ seconds })}</p>{/if}
      {#if !policy.data && showReadRetry(policy)}
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p id={phonePolicyErrorId} role="status"
            >{m.auth_phone_policy_load_failed()}</p
          >
          <Button
            variant="neutral"
            size="sm"
            aria-describedby={phonePolicyErrorId}
            loading={policy.isFetching}
            onclick={() => policy.refetch({ cancelRefetch: false })}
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
        {#each m.auth_legal.parts() as part, i (i)}
          {#if part.type === "text"}
            {part.value}
          {:else if part.type === "markup-standalone" && part.name === "terms"}
            <a
              class="text-primary-base underline"
              href={localizeHref("/legal/terms")}
              target={newTabTarget()}
              rel="noopener noreferrer">{m.settings_terms_of_service()}</a
            >
          {:else if part.type === "markup-standalone" && part.name === "privacy"}
            <a
              class="text-primary-base underline"
              href={localizeHref("/legal/privacy")}
              target={newTabTarget()}
              rel="noopener noreferrer">{m.settings_privacy_policy()}</a
            >
          {/if}
        {/each}
      </p>
    {:else if view.step === "code"}
      {@const recipient = view.recipient}
      <p class="leading-relaxed wrap-anywhere">
        {m.auth_code_sent({
          destination: destination(recipient),
        })}
      </p>
      <form
        class="
          grid gap-4
          max-md:grid-cols-1
        "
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
          class="
            h-12.5 rounded-lg text-base
            max-md:h-auto max-md:min-h-12.5 max-md:px-[min(2rem,8%)]
            max-md:whitespace-normal
          "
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
    {:else if step === "guest"}
      {#if guestResult?.kind === "review"}
        {#if confirmDelete}
          <p tabindex="-1" data-step-focus>{m.auth_guest_warning()}</p>
          <Button
            size="block"
            variant="danger"
            disabled={busy}
            onclick={() => reviewGuest("delete")}
            >{m.auth_guest_confirm()}</Button
          >
        {:else}
          <p tabindex="-1" data-step-focus>{m.auth_guest_explain()}</p>
          {#if guestResult.counts.length}
            <table class="w-full text-start text-sm">
              <thead
                ><tr
                  ><th class="text-start">{m.auth_guest_title()}</th><th
                    >{m.auth_guest_transfer()}</th
                  ><th>{m.auth_guest_conflict()}</th></tr
                ></thead
              >
              <tbody>
                {#each guestResult.counts as row (row.category)}
                  <tr
                    ><th scope="row" class="py-1 text-start font-normal"
                      >{categories[row.category]()}</th
                    ><td class="text-center">{row.transfer}</td><td
                      class="text-center">{row.conflict}</td
                    ></tr
                  >
                {/each}
              </tbody>
            </table>
          {/if}
          <Button
            size="block"
            variant="solid"
            disabled={busy}
            onclick={() => reviewGuest("merge")}>{m.auth_guest_merge()}</Button
          >
          <Button
            size="block"
            variant="quiet"
            disabled={busy}
            onclick={() => showDeleteConfirmation(true)}
            >{m.auth_guest_delete()}</Button
          >
        {/if}
      {:else if guestResult?.kind === "unavailable"}
        <p tabindex="-1" data-step-focus>{m.auth_verification_changed()}</p>
        <Button disabled={busy} onclick={returnToEntry}
          >{m.auth_start_again()}</Button
        >
      {:else}
        {#if guestResult?.kind === "settling"}<p
            tabindex="-1"
            data-step-focus
            role="status">{m.auth_guest_wait()}</p
          >{/if}
        <Button data-step-focus loading={busy} onclick={() => reviewGuest()}
          >{m.project_create_check_again()}</Button
        >
      {/if}
      <Button
        variant="ghost"
        disabled={busy}
        onclick={() => {
          setOpen(false);
        }}>{m.auth_guest_cancel()}</Button
      >
    {:else if step === "check"}
      <p tabindex="-1" data-step-focus role="status">
        {action === "check" ? m.auth_session_checking() : m.auth_unconfirmed()}
      </p>
      <Button size="block" loading={action === "check"} onclick={check}
        >{m.project_create_check_again()}</Button
      >
      {#if !activeUserId}<Button
          variant="quiet"
          disabled={busy}
          onclick={returnToEntry}>{m.auth_start_again()}</Button
        >{/if}
    {:else if confirmedUserId !== undefined && activeUserId === confirmedUserId && attemptId !== undefined}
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
          signup={{ attemptId, userId: confirmedUserId }}
          {dir}
          {onerror}
          ondone={onclose}
          onlanguages={() => go({ step: "languages" })}
        />
      </div>
    {:else}
      <p role="status">{m.auth_session_error()}</p>
    {/if}
    {#if resendRestriction && step === "code" && error !== resendRestriction}
      <p role="status">{resendRestriction}</p>
    {/if}
    {#if error}<p id={errorId} role="alert" class="text-sm text-red-darkest">
        {error}
      </p>{/if}
  </div>
</Dialog>
