<script lang="ts">
  import {
    createQuery,
    skipToken,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onMount, type Snippet, tick, untrack } from "svelte";

  import { accountSetup, readProfileUsername } from "#lib/api/account-setup.js";
  import {
    activeSessionOptions,
    createConfiguredSessionClient,
    logoutActiveSession,
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import {
    previewAccount,
    previewAccountStorageKey,
    previewLanguageStorageKey,
  } from "#lib/api/agora/preview-account.js";
  import {
    accountNotificationSource,
    createPreviewNotificationSource,
    type PreviewInboxDetails,
  } from "#lib/api/notifications.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, localizeHref } from "#lib/paraglide/runtime.js";
  import { beforeNavigate, goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { accountSettingsUrl } from "$logic/agora/account-settings-url.js";
  import type { SpokenLanguagePreferences } from "$logic/agora/spoken-languages.js";
  import { provideNotifications } from "$state/agora/notifications.svelte.js";
  import { provideOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
  import { provideStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import type { ParticipantOwner } from "$state/agora/workspace-projects.svelte.js";
  import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import {
    dismissToast,
    showStatusToast,
    showSuccessToast,
  } from "$ui/shared/toast.js";
  import Toaster from "$ui/shared/toaster.svelte";

  import { membersHref, organizationsHref } from "./organization-links.js";
  import SignInDialog from "./sign-in-dialog.svelte";
  import type {
    AccountDeletion,
    WorkspaceSessionControls,
  } from "./view-types.js";

  let {
    requiredIdentity,
    children,
  }: {
    requiredIdentity: (typeof page.data)["requiredIdentity"];
    children: Snippet<
      [
        WorkspaceSessionControls,
        signedInUserId: string | undefined,
        participantOwner: ParticipantOwner | undefined,
      ]
    >;
  } = $props();
  const queryClient = useQueryClient();
  let client = $state.raw<ReturnType<typeof createConfiguredSessionClient>>();
  let initialized = $state(false);
  let sessionChanged = $state(false);
  let previewSelected = $state(false);
  let previewConfirmedHere = $state(false);
  function restorePreview() {
    if (!previewAccount) return;
    // Storage and BFCache restoration are not a fresh choice on this tab.
    // A logout and another login may already have restored the same fixture ID.
    previewConfirmedHere = false;
    try {
      previewSelected =
        localStorage.getItem(previewAccountStorageKey) ===
        previewAccount.userId;
      if (!previewSelected)
        sessionStorage.removeItem(previewLanguageStorageKey);
    } catch {
      /* Storage is optional; the local session still works in memory. */
    }
  }
  function selectPreview(selected: boolean) {
    if (!previewAccount) return;
    previewSelected = selected;
    previewConfirmedHere = selected;
    try {
      if (selected)
        localStorage.setItem(previewAccountStorageKey, previewAccount.userId);
      else {
        localStorage.removeItem(previewAccountStorageKey);
        sessionStorage.removeItem(previewLanguageStorageKey);
      }
    } catch {
      /* Storage is optional. */
    }
  }
  onMount(() => {
    restorePreview();
    client = createConfiguredSessionClient({ queryClient });
    initialized = true;
    return cancelLogin;
  });
  const session = createQuery(() =>
    client
      ? activeSessionOptions({ client })
      : {
          queryKey: ["active-session"] as const,
          queryFn: skipToken,
        },
  );
  let signingOut = $state(false);
  let verifying = $state(false);
  let logoutUnconfirmed = $state(false);
  const requiresReload = $derived(
    sessionChanged || session.error instanceof SessionChangedError,
  );
  function reportSessionError(cause: unknown) {
    if (cause instanceof SessionChangedError) {
      sessionChanged = true;
      signIn = undefined;
    }
  }
  const userId = $derived(
    !requiresReload &&
      !signingOut &&
      !logoutUnconfirmed &&
      (session.data?.kind === "signed-in" || session.data?.kind === "guest")
      ? session.data.userId
      : undefined,
  );
  const signedInUserId = $derived(
    session.data?.kind === "signed-in" ? userId : undefined,
  );
  const canPreviewInbox = $derived(
    initialized &&
      !userId &&
      !requiresReload &&
      !logoutUnconfirmed &&
      !signingOut &&
      !verifying &&
      (!client || !!session.data || session.errorUpdateCount > 0),
  );
  const workspaceAccountGate = $derived(
    requiredIdentity === "workspace-account",
  );
  const previewEligible = $derived(!!previewAccount && canPreviewInbox);
  // On a fresh visit, a failed check isn't proof the device is signed out.
  // Offline access then needs a new, explicit local sign-in.
  const localAccount = $derived(
    previewSelected &&
      previewEligible &&
      (!client || !!session.data || previewConfirmedHere)
      ? previewAccount
      : undefined,
  );
  // A real device identity supersedes the demo. Logging out of it must not
  // resurrect an earlier preview session.
  function retireSupersededPreview() {
    if (previewSelected && (userId || requiresReload)) selectPreview(false);
  }
  $effect(retireSupersededPreview);
  const gateUserId = $derived(
    requiredIdentity === "known-device"
      ? userId
      : workspaceAccountGate
        ? (signedInUserId ?? localAccount?.userId)
        : signedInUserId,
  );
  const readPreview = provideOrganizationWorkspace(() => localAccount);
  const preview = $derived(readPreview());
  const deletion = $derived.by((): AccountDeletion | undefined => {
    if (userId) return { kind: signedInUserId ? "signed-in" : "guest" };
    const owner = preview;
    if (!owner)
      return localAccount ? { kind: "preview", confirm: undefined } : undefined;
    return {
      kind: "preview",
      confirm() {
        if (readPreview() !== owner) return;
        const org = owner.workspace.deletionBlocker();
        if (org)
          return {
            organization: org.name,
            membersHref: membersHref(org.organizationSlug),
          };
        selectPreview(false);
        showSuccessToast({
          id: "preview-account-deletion",
          message: m.account_deletion_done(),
        });
        void goto(localizeHref(resolve("/(agora)/projects")), {
          replace: true,
        });
      },
    };
  });
  const readPreviewInboxDetails = $derived.by(() => {
    const recipient = preview;
    if (!recipient) return undefined;
    return (): PreviewInboxDetails => ({
      hasEmail: !!recipient.profile.email,
      invitations: recipient.workspace.invitationNotifications,
    });
  });
  const refreshPreviewInbox = provideNotifications({
    queryClient,
    getOwner: () => {
      if (userId && client)
        return {
          preview: false,
          userId,
          source: accountNotificationSource(client),
        };
      if (createPreviewNotificationSource && canPreviewInbox) {
        // A visit acknowledges the whole head, including the recipient's
        // invitations. Wait for those fixtures before acknowledging anything.
        if (localAccount && !preview) return undefined;
        return {
          preview: true,
          userId: localAccount?.userId,
          source: createPreviewNotificationSource(readPreviewInboxDetails),
        };
      }
      return undefined;
    },
    isOpen: () => page.route.id === "/(agora)/notifications",
    reportSessionError,
  });
  // The sample source is local: expiry or revocation can remove an offer
  // without navigation, polling, or a request to the private API.
  function observePreviewDetails() {
    if (readPreviewInboxDetails?.()) untrack(refreshPreviewInbox);
  }
  $effect(observePreviewDetails);
  const signedOut = $derived(session.data?.kind === "signed-out");
  // A replaced device must retire even a visitor's in-memory responses.
  // Its missing user ID alone cannot distinguish it from the previous visitor.
  const participantOwner = $derived.by((): ParticipantOwner | undefined => {
    if (requiresReload) return undefined;
    if (userId === undefined || !client)
      return {
        userId: undefined,
        accountStatus: signedOut ? "signed-out" : "visitor",
      };
    const ownerClient = client;
    return {
      userId,
      // Registering the same guest updates eligibility without replacing
      // the owner of their in-memory survey responses.
      get accountStatus(): "guest" | "signed-in" {
        return signedInUserId === undefined ? "guest" : "signed-in";
      },
      readUsername: (signal) =>
        readProfileUsername({ client: ownerClient, signal }),
    };
  });
  const drafts = provideStatementDraftSession({
    identity() {
      if (requiresReload) return "changed";
      if (logoutUnconfirmed) return "unavailable";
      if (!initialized || signingOut || verifying) return "pending";
      if (userId !== undefined) return { kind: "user", userId };
      if (
        !client ||
        session.data?.kind === "unknown" ||
        session.data?.kind === "signed-out"
      )
        return { kind: "visitor" };
      // A retry or refetch without cached data can still be "pending".
      // Once a check fails, keep memory-only editing available during retries.
      return session.errorUpdateCount > 0 || session.failureCount > 0
        ? "unavailable"
        : "pending";
    },
  });
  let signIn = $state.raw<HTMLElement>();
  let previewOnly = $state(false);
  let loadingLoginButton = $state.raw<HTMLElement>();
  let gateButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let offeredGateUrl: string | undefined;
  let intent = 0;
  let checkingOpener: HTMLElement | undefined;
  let spinnerTimer: number | undefined;
  const loginToastId = "workspace-login";
  function cancelLogin() {
    intent++;
    checkingOpener = undefined;
    window.clearTimeout(spinnerTimer);
    loadingLoginButton = undefined;
    signIn = undefined;
    previewOnly = false;
    dismissToast(loginToastId);
  }
  beforeNavigate(({ from, to }) => {
    if (from?.url.href !== to?.url.href) {
      cancelLogin();
      offeredGateUrl = undefined;
    }
  });

  async function login({
    opener,
    afterCheck,
    automatic = false,
  }: WorkspaceLoginTarget & { automatic?: boolean }) {
    if (
      !opener.isConnected ||
      !canLogin ||
      checkingOpener?.isConnected ||
      signIn
    )
      return;
    if (requiredIdentity) offeredGateUrl = page.url.href;
    dismissToast(loginToastId);
    const current = ++intent;
    const hadFocus = document.activeElement === opener;
    const openerContainer = opener.parentElement;
    checkingOpener = opener;
    window.clearTimeout(spinnerTimer);
    if (!automatic) {
      spinnerTimer = window.setTimeout(
        () => (loadingLoginButton = opener),
        250,
      );
    }
    let outcome: "form" | "already-signed-in" | "unreachable" | "preview";
    try {
      if (client) {
        const status = await readSessionForLogin({ client, queryClient });
        outcome = status.kind === "signed-in" ? "already-signed-in" : "form";
      } else outcome = "preview";
    } catch (cause) {
      if (current !== intent) return;
      reportSessionError(cause);
      if (cause instanceof SessionChangedError) return;
      outcome = offerPreview ? "preview" : "unreachable";
    } finally {
      if (current === intent) {
        window.clearTimeout(spinnerTimer);
        loadingLoginButton = undefined;
        checkingOpener = undefined;
      }
    }
    function present(focusTarget: HTMLElement) {
      if (current !== intent || blocked) return;
      if (outcome === "form" || outcome === "preview") {
        if (canLogin && focusTarget.isConnected) {
          previewOnly = outcome === "preview";
          signIn = focusTarget;
        }
      } else if (!automatic) {
        // The loading button loses keyboard focus when disabled. A confirmed
        // account can also replace it. Don't move focus the user has claimed.
        if (hadFocus && document.activeElement === document.body) {
          const target = focusTarget.isConnected
            ? focusTarget
            : openerContainer?.querySelector("button:not(:disabled)");
          if (target instanceof HTMLElement && target.isConnected) {
            target.focus({ preventScroll: true });
          }
        }
        showStatusToast({
          id: loginToastId,
          message:
            outcome === "unreachable"
              ? m.auth_login_unreachable()
              : m.auth_already_signed_in(),
        });
      }
    }
    await tick();
    if (current !== intent) return;
    if (afterCheck) afterCheck(present);
    else present(opener);
  }

  async function logout() {
    if (!client || signingOut) return;
    signingOut = true;
    signIn = undefined;
    try {
      await logoutActiveSession({ client, queryClient });
      drafts.retireUser();
    } catch (cause) {
      reportSessionError(cause);
      // A dropped logout reply may have revoked this session. Hide the old
      // identity until a fresh read, without replaying the logout mutation.
      logoutUnconfirmed = true;
    } finally {
      signingOut = false;
    }
  }

  async function retry() {
    if (requiresReload) {
      window.location.reload();
      return;
    }
    if (!client || session.isFetching) return;
    if (!logoutUnconfirmed) {
      await session.refetch();
      return;
    }
    try {
      await refreshActiveSession({ client, queryClient });
      logoutUnconfirmed = false;
    } catch (cause) {
      reportSessionError(cause);
    }
  }
  const blocked = $derived(requiresReload || logoutUnconfirmed);
  const offerPreview = $derived(
    previewEligible && (!requiredIdentity || workspaceAccountGate),
  );
  function enterPreview() {
    if (!offerPreview || signedInUserId || blocked) return;
    selectPreview(true);
    cancelLogin();
  }
  const canLogin = $derived(
    (!!client || offerPreview) &&
      !signedInUserId &&
      (!localAccount || (requiredIdentity && !workspaceAccountGate)) &&
      !signingOut &&
      !verifying &&
      !blocked,
  );
  const profile = createQuery(() => {
    const ownerClient = client;
    return {
      queryKey: ["participant-username", signedInUserId],
      queryFn:
        signedInUserId && ownerClient && !signIn
          ? async ({ signal }) => {
              try {
                return await readProfileUsername({
                  client: ownerClient,
                  signal,
                });
              } catch (error) {
                if (!signal.aborted) reportSessionError(error);
                throw error;
              }
            }
          : skipToken,
      ...safeReadRetry,
      staleTime: 30_000,
      gcTime: 0,
    };
  });
  const spokenLanguages = $derived.by(
    (): SpokenLanguagePreferences | undefined => {
      const owner = signedInUserId;
      const ownerClient = client;
      if (!owner || !ownerClient) return undefined;
      return {
        userId: owner,
        read({ signal, displayLanguage }) {
          return accountSetup({
            client: ownerClient,
            signal,
            currentDisplayLanguage: displayLanguage,
          }).readLanguages();
        },
        save({ languages, signal, displayLanguage }) {
          if (signedInUserId !== owner) throw new SessionChangedError();
          return accountSetup({
            client: ownerClient,
            signal,
            currentDisplayLanguage: displayLanguage,
          }).saveLanguages(languages);
        },
      };
    },
  );
  function offerProtectedLogin(opener: HTMLElement) {
    if (
      !workspaceAccountGate &&
      canLogin &&
      session.isSuccess &&
      offeredGateUrl !== page.url.href
    ) {
      // Direct visits keep their URL. Closing the form leaves the gate in
      // place without automatically prompting again on a background refresh.
      untrack(() => void login({ opener, automatic: true }));
    }
  }
</script>

<svelte:window
  onstorage={(event: StorageEvent) => {
    if (!event.key || event.key === previewAccountStorageKey) restorePreview();
  }}
  onpageshow={restorePreview}
/>

{#snippet status(compact: boolean)}
  <div class="grid gap-1 text-sm text-ink-light">
    <span role="status" class={[compact && "sr-only"]}
      >{requiresReload ? m.auth_session_error() : m.auth_logout_error()}</span
    >
    <Button
      variant="neutral"
      size={compact ? "icon" : "sm"}
      disabled={session.isFetching}
      aria-label={m.auth_retry()}
      title={m.auth_retry()}
      onclick={retry}
    >
      {#if compact}<span
          class="icon-[lucide--rotate-cw] size-4"
          aria-hidden="true"
        ></span>{:else}{m.auth_retry()}{/if}
    </Button>
  </div>
{/snippet}

{#if drafts.cleanupFailed}
  <div
    role="alert"
    class="flex items-center gap-2 p-2 text-sm text-red-darkest"
  >
    {m.participant_statement_draft_storage_error()}
    <Button variant="neutral" size="sm" onclick={drafts.retryCleanup}
      >{m.auth_retry()}</Button
    >
  </div>
{/if}

{#if requiredIdentity && !gateUserId}
  <main
    id="main-content"
    tabindex="-1"
    class="
      grid min-h-dvh place-content-center justify-items-center gap-4 px-6
      text-center
    "
  >
    {#if blocked}
      {@render status(false)}
    {:else if !initialized || (client !== undefined && session.isPending && session.errorUpdateCount === 0) || signingOut}
      <p role="status">{m.auth_session_checking()}</p>
    {:else if client !== undefined || offerPreview}
      <h1 class="text-title-md font-semibold">{m.auth_login_required()}</h1>
      <Button
        {@attach offerProtectedLogin}
        bind:ref={gateButton}
        disabled={!canLogin}
        loading={loadingLoginButton === gateButton}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
          login({ opener: event.currentTarget })}
        >{m.app_account_login()}</Button
      >
    {:else}
      <p role="status">{m.auth_login_unavailable()}</p>
    {/if}
    <Button variant="quiet" href={localizeHref(resolve("/(agora)/projects"))}
      >{m.project_create_back()}</Button
    >
  </main>
{:else}
  {#key requiredIdentity && !workspaceAccountGate ? gateUserId : undefined}
    {@render children(
      {
        deletion,
        canOpenOrganizationWorkspace: previewEligible,
        accountStatus: blocked && !signingOut ? status : undefined,
        account: signedInUserId
          ? {
              userId: signedInUserId,
              username: profile.data,
              email:
                session.data?.kind === "signed-in"
                  ? session.data.email
                  : undefined,
              maskedPhone:
                session.data?.kind === "signed-in"
                  ? session.data.maskedPhone
                  : undefined,
              spokenLanguages,
              retryUsername: profile.isError
                ? () => void profile.refetch()
                : undefined,
            }
          : (preview?.profile ?? localAccount),
        accountActions:
          signedInUserId !== undefined || localAccount !== undefined
            ? {
                accountSettingsHref: accountSettingsUrl({
                  url: page.url,
                  open: true,
                }).href,
                organizationsHref: previewAccount
                  ? organizationsHref()
                  : undefined,
                logout: localAccount
                  ? () => {
                      selectPreview(false);
                    }
                  : () => void logout(),
              }
            : undefined,
        onlogin: canLogin ? (target) => void login(target) : undefined,
        loadingLoginButton,
      },
      signedInUserId,
      participantOwner,
    )}
  {/key}
{/if}

{#if signIn && previewOnly && offerPreview && !blocked}
  <Dialog
    open
    variant="auth"
    title={m.app_account_login()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    rootProps={{
      onOpenChange(open) {
        if (!open) cancelLogin();
      },
    }}
  >
    {#if client}<p role="status">{m.auth_login_unreachable()}</p>{/if}
    <Button variant="solid" onclick={enterPreview}
      >{m.auth_preview_jamie()}</Button
    >
  </Dialog>
{:else if signIn && client && !blocked}
  <SignInDialog
    {client}
    opener={signIn}
    activeUserId={signedInUserId}
    onpreview={offerPreview ? enterPreview : undefined}
    onverifyingchange={(value: boolean) => (verifying = value)}
    onerror={reportSessionError}
    onclose={() => {
      signIn = undefined;
    }}
  />
{/if}
<Toaster dir={getTextDirection()} />
