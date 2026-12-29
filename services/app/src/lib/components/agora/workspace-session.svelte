<script lang="ts">
  import {
    createQuery,
    matchQuery,
    type QueryFilters,
    skipToken,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { flushSync, onMount, type Snippet, tick, untrack } from "svelte";
  import { toStore } from "svelte/store";

  import {
    createAccountDeletionApi,
    pendingDeletionDevice,
    readDeletionOutcome,
    storeDeletionDevice,
  } from "#lib/api/account-deletion.js";
  import { accountSetup, readProfileUsername } from "#lib/api/account-setup.js";
  import {
    activeSessionOptions,
    finishLogout,
    getSessionClientFactory,
    logoutActiveSession,
    notifyDeviceLogout,
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import { resetActivityReports } from "#lib/api/activity-report-cache.js";
  import { activitySurveyReportKey } from "#lib/api/activity-survey-report.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    deviceSessionsKey,
    logoutEverywhere,
    pendingLogoutOperation,
    storeLogoutOperation,
  } from "#lib/api/device-sessions.js";
  import { gatheringDraftKey } from "#lib/api/gathering-draft.js";
  import { ownGatheringResponseKey } from "#lib/api/gathering-participant-read.js";
  import { linkedOpinionKey } from "#lib/api/linked-opinion.js";
  import { mappingDraftKey } from "#lib/api/mapping-draft.js";
  import { prioritizingDraftKey } from "#lib/api/prioritizing-draft.js";
  import { projectManagementSettingsKey } from "#lib/api/project-management-cache.js";
  import {
    projectManagementQueryKey,
    projectManagementQueryOptions,
  } from "#lib/api/project-management-query.js";
  import { publishedQvSetupKey, qvResultsKey } from "#lib/api/published-qv.js";
  import { readDeviceLoginStatus } from "#lib/api/read-device-login-status.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import { deviceLogoutStorageKey } from "#lib/api/session-context.js";
  import {
    guestOutcomeOptions,
    readPendingSignup,
    signupOutcomeOptions,
    storePendingSignup,
  } from "#lib/api/signup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
  import { navigating, page, updated } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    accountSettingsUrl,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import { provideDraftSettingsEdits } from "$state/agora/draft-settings.js";
  import {
    createGatheringDrafts,
    provideGatheringDrafts,
  } from "$state/agora/gathering-participant-drafts.js";
  import { provideNotifications } from "$state/agora/notifications.svelte.js";
  import {
    clearStatementDrafts,
    mergeStatementDrafts,
  } from "$state/agora/participant-statement-draft.js";
  import { createParticipationHistoryScope } from "$state/agora/participation-history.svelte.js";
  import { provideStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import type { ParticipantOwner } from "$state/agora/workspace-projects.svelte.js";
  import { signInEntry } from "$ui/agora/sign-in-entry.js";
  import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import {
    dismissToast,
    showStatusToast,
    showSuccessToast,
  } from "$ui/shared/toast.js";
  import Toaster from "$ui/shared/toaster.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { watchDeployment } from "./deployment-notice.js";
  import { setupDialogHistory } from "./dialog-history.js";
  import { showGuestSignInSuccess } from "./guest-sign-in-feedback.js";
  import LiveDeletionDialog from "./live-deletion-dialog.svelte";
  import { createLiveRefresh, provideLiveRefresh } from "./live-refresh.js";
  import {
    manageHref,
    managementProjectSlugHref,
    manageRoute,
  } from "./management-navigation.js";
  import { organizationsHref } from "./organization-links.js";
  import {
    type ProjectListFilters,
    provideProjectManagementList,
  } from "./project-management-list.js";
  import { provideProjectManagementSession } from "./project-management-session.js";
  import SessionCurtain from "./session-curtain.svelte";
  import SignInDialog from "./sign-in-dialog.svelte";
  import { provideTranslationRequests } from "./translation-requests.svelte.js";
  import type {
    AccountDeletion,
    AccountDeletionResult,
    AccountSettingsUser,
    WorkspaceSessionControls,
  } from "./view-types.js";
  import {
    deletionDialogHost,
    type getDeletionDialog,
    provideDeletionDialog,
  } from "./workspace-deletion-context.js";

  let {
    requiredIdentity,
    embedded = false,
    preview = false,
    keepParticipantMounted = false,
    children,
  }: {
    requiredIdentity: (typeof page.data)["requiredIdentity"];
    embedded?: boolean;
    preview?: boolean;
    keepParticipantMounted?: boolean;
    children: Snippet<
      [
        WorkspaceSessionControls,
        signedInUserId: string | undefined,
        participantOwner: ParticipantOwner | undefined,
        protectedContent: Snippet | undefined,
      ]
    >;
  } = $props();
  const queryClient = useQueryClient();
  // Standalone sign-in and the workspace are siblings. Both use the same
  // in-memory stack. Embedded activities must not push the outer page's history.
  const dialogHistory = untrack(() => embedded)
    ? undefined
    : setupDialogHistory((dialogVisit) =>
        goto((page.shallow?.url ?? page.url).href, {
          shallow: true,
          reset: false,
          state: { ...page.state, dialogVisit },
        }),
      );
  if (dialogHistory) $effect(dialogHistory.observe);
  const draftSettingsEdits = provideDraftSettingsEdits();
  const getSessionClient = getSessionClientFactory();
  let client = $state.raw<ReturnType<typeof getSessionClient>>();
  const liveRefresh = createLiveRefresh({
    getApiOrigin: () => client?.getConfig().baseUrl,
    onReportInvalidation(event) {
      void resetActivityReports({ cache: queryClient, ...event });
    },
  });
  provideLiveRefresh(liveRefresh);
  let initialized = $state(false);
  let online = $state(true);
  let sessionChanged = $state(false);
  let accountDeletionWorking = $state(false);
  let deletionToCheck = $state<string>();
  let replaceDeletedAccountKey = $state.raw<() => Promise<void>>();
  const lifetime = new AbortController();
  onMount(() => {
    if (preview) return;
    return watchDeployment({
      available: toStore(() => updated.current),
      check: () => updated.check(),
    });
  });
  onMount(() => {
    if (!preview) client = getSessionClient();
    const device = embedded || !client ? undefined : pendingDeletionDevice();
    if (device) {
      startDeletionCheck(device);
      void retry();
    }
    const operationId =
      embedded || deletionToCheck ? undefined : pendingLogoutOperation();
    if (client && operationId)
      void logoutAll({ operationId, userId: undefined });
    const pending =
      embedded || deletionToCheck ? undefined : readPendingSignup();
    const navigation = performance.getEntriesByType("navigation").at(0);
    if (
      pending?.visit === page.url.href &&
      navigation instanceof PerformanceNavigationTiming &&
      navigation.type === "reload"
    ) {
      pendingSignup = pending;
      void recoverSignupOnReload();
    } else if (pending) storePendingSignup(undefined);
    initialized = true;
    return () => {
      lifetime.abort();
      liveRefresh.dispose();
      cancelLogin();
    };
  });
  const session = createQuery(() =>
    client
      ? {
          ...activeSessionOptions({ client }),
          // A generic session read cannot settle an ambiguous deletion write.
          // Keep the outcome action available until the signed check settles it.
          enabled:
            !accountDeletionWorking &&
            !deletionToCheck &&
            !replaceDeletedAccountKey,
        }
      : {
          queryKey: ["active-session"] as const,
          queryFn: skipToken,
        },
  );
  const identityPending = $derived(
    !initialized ||
      (client !== undefined &&
        session.isPending &&
        session.errorUpdateCount === 0),
  );
  let signingOut = $state(false);
  let verifying = $state(false);
  let logoutUnconfirmed = $state(false);
  let pendingLogoutAll = $state<string>();
  let currentLogoutOwner: string | undefined;
  let sessionEnded = $state(false);
  let wasSignedIn = false;
  onMount(() => {
    if (!client) return;
    const { queryKey } = activeSessionOptions({ client });
    wasSignedIn = queryClient.getQueryData(queryKey)?.kind === "signed-in";
    // Only a confirmed transition counts. A failed refresh can leave the
    // previous account cached through multiple focus/reconnect attempts.
    return queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type !== "updated" ||
        event.action.type !== "success" ||
        !matchQuery({ queryKey, exact: true }, event.query)
      )
        return;
      const current = queryClient.getQueryData(queryKey);
      if (current?.kind === "signed-out") {
        if (wasSignedIn && !signingOut && !blocked && !accountDeletionWorking)
          sessionEnded = true;
      } else sessionEnded = false;
      wasSignedIn = current?.kind === "signed-in";
      if (
        current?.kind === "guest" ||
        (current?.kind === "signed-in" && current.userId !== currentLogoutOwner)
      )
        currentLogoutOwner = undefined;
    });
  });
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
  const guestUserId = $derived(
    session.data?.kind === "guest" ? userId : undefined,
  );

  // Keep the editor mounted while the browser freezes the document. Ordinary
  // tab focus and SPA navigation don't need to interrupt a confirmed session.
  let curtain = $state<"checking" | "failed">();
  let sessionCheck = 0;
  function suspendSession() {
    sessionCheck++;
    curtain = "checking";
  }

  async function resumeSession() {
    if (!client || accountDeletionWorking) return;
    if (deletionToCheck || replaceDeletedAccountKey) {
      await retry();
      return;
    }
    const check = ++sessionCheck;
    const superseded = () => check !== sessionCheck || lifetime.signal.aborted;
    curtain = "checking";
    // A restore must not join an initial read started before navigation.
    await queryClient.cancelQueries({
      queryKey: activeSessionOptions({ client }).queryKey,
      exact: true,
    });
    if (superseded()) return;
    const result = await session.refetch();
    if (superseded()) return;
    // An interrupted first read has no private screen to protect. Leave the
    // public page and its normal session retry available during an outage.
    curtain = userId && !result.isSuccess ? "failed" : undefined;
  }

  function observeSessionRecovery() {
    // TanStack also rechecks on focus and reconnect, without a Retry click.
    if (curtain === "failed" && (session.isSuccess || !userId))
      curtain = undefined;
  }
  $effect(observeSessionRecovery);

  function onDeviceLogout(event: StorageEvent) {
    if (event.key !== deviceLogoutStorageKey || !event.newValue || !client)
      return;
    wasSignedIn = false;
    sessionEnded = false;
    currentLogoutOwner = undefined;
    // Don't reset the identity under a signed deletion check. Its completion
    // must either retire this account or revalidate the session first.
    if (
      accountDeletionWorking ||
      deletionToCheck ||
      (event.newValue === "unconfirmed" && userId && session.isEnabled)
    ) {
      flushSync(suspendSession);
      void resumeSession();
      return;
    }
    // Cancel even the first read, before this tab knows its account.
    sessionCheck++;
    void queryClient.resetQueries({
      queryKey: activeSessionOptions({ client }).queryKey,
      exact: true,
    });
    curtain = undefined;
  }

  function markLogoutUnconfirmed() {
    logoutUnconfirmed = true;
    notifyDeviceLogout("unconfirmed");
  }

  let deletionDialog = $state<ReturnType<typeof getDeletionDialog>>();
  const deletionHost = deletionDialogHost.provide();
  provideDeletionDialog({
    open(target) {
      deletionDialog?.open(target);
    },
  });
  let subscriptionOwner = $state<string>();
  provideProjectManagementSession({
    get identityStatus() {
      return identityStatus;
    },
    get resumeSubscription() {
      return (
        !signIn &&
        subscriptionOwner !== undefined &&
        subscriptionOwner === signedInUserId
      );
    },
    dismissSubscription() {
      subscriptionOwner = undefined;
    },
    reportSessionError,
    get client() {
      return embedded && (blocked || !session.data || signingOut)
        ? undefined
        : client;
    },
    get userId() {
      return signedInUserId;
    },
    get isGuest() {
      return guestUserId !== undefined;
    },
    get username() {
      return profile.data;
    },
  });
  function trackParticipantReader() {
    const viewer = userId;
    if (!viewer) return;
    return () => {
      queryClient.removeQueries({ queryKey: [linkedOpinionKey, viewer] });
      queryClient.removeQueries({
        queryKey: ["contribution-submissions", viewer],
      });
      queryClient.removeQueries({ queryKey: ["gathering-review", viewer] });
      queryClient.removeQueries({
        queryKey: ["participant-project-search", viewer],
      });
      queryClient.removeQueries({
        predicate: ({ meta, queryKey }) =>
          (queryKey[0] === "participation-survey" && queryKey[2] === viewer) ||
          (meta?.privateResultsUserId === viewer &&
            (queryKey[0] === "participant-project-page" ||
              queryKey[0] === "participant-project-navigation" ||
              queryKey[0] === "participant-project-documents" ||
              queryKey[0] === "conversation-page" ||
              queryKey[0] === "branded-conversation-page" ||
              meta.participantMethodReportSlugId !== undefined ||
              (queryKey[0] === activitySurveyReportKey &&
                queryKey[2] === "participant"))),
      });
      queryClient.removeQueries({
        queryKey: [ownGatheringResponseKey, viewer],
      });
    };
  }
  $effect(trackParticipantReader);
  const gatheringDraftOwner = $derived(requiresReload ? null : userId);
  // Session discovery can temporarily have no data after a lost reply.
  // Isolate the last confirmed map until the next identity is known.
  let confirmedGathering:
    | {
        userId: string;
        drafts: ReturnType<typeof createGatheringDrafts>;
      }
    | undefined;
  let gatheringDrafts = $derived(
    gatheringDraftOwner && confirmedGathering?.userId === gatheringDraftOwner
      ? confirmedGathering.drafts
      : createGatheringDrafts(),
  );
  $effect(() => {
    if (!session.data && !requiresReload && !signingOut) return;
    const current = gatheringDrafts;
    confirmedGathering = userId ? { userId, drafts: current } : undefined;
  });
  provideGatheringDrafts({
    get current() {
      return gatheringDrafts;
    },
  });
  const gateUserId = $derived(
    requiredIdentity === "known-device" ? userId : signedInUserId,
  );

  function startDeletionCheck(device: string) {
    deletionToCheck = device;
    suspendSession();
    notifyDeviceLogout("unconfirmed");
  }

  async function checkDeletion(): Promise<AccountDeletionResult> {
    const device = deletionToCheck;
    const original = client;
    if (!device || !original) return { kind: "unavailable" };
    let result: AccountDeletionResult = { kind: "unavailable" };
    if ((await original.deviceReference()) === device) {
      const replaceKey = await original.prepareKeyReplacement();
      const outcome = await readDeletionOutcome({
        client: original,
        queryClient,
        scope: device,
        assertCurrent() {
          throwIfAborted(lifetime.signal);
          if (client !== original) throw new SessionChangedError();
        },
      });
      if (outcome.kind === "deleted")
        return await finishAccountDeletion(replaceKey);
      if (outcome.kind === "active") result = { kind: "active" };
    }
    // A successful "unconfirmed" read can mean the receipt expired. Neither
    // that nor an active account proves the device is still signed in.
    deletionToCheck = undefined;
    storeDeletionDevice(undefined);
    return result;
  }

  function finishDeletionCheck() {
    accountDeletionWorking = false;
    if (lifetime.signal.aborted || deletionToCheck || !curtain) return;
    if (!userId || replaceDeletedAccountKey) curtain = undefined;
    else void resumeSession();
  }

  async function finishAccountDeletion(
    replaceKey: () => Promise<void>,
  ): Promise<AccountDeletionResult> {
    if (!client) return { kind: "unavailable" };
    const { queryKey } = activeSessionOptions({ client });
    await queryClient.cancelQueries({ queryKey, exact: true });
    const settingsVisit = isAccountSettingsUrl(page.url);
    deletionToCheck = undefined;
    storeDeletionDevice(undefined);
    cancelLogin();
    pendingSignup = undefined;
    storePendingSignup(undefined);
    drafts.retireUser();
    queryClient.setQueryData(queryKey, { kind: "visitor" });
    replaceDeletedAccountKey = replaceKey;
    await rotateDeletedAccountKey();
    showSuccessToast({
      id: "account-deletion",
      message: m.account_deletion_done(),
    });
    if (settingsVisit && isAccountSettingsUrl(page.url)) {
      try {
        await goto(manageHref(), { replace: true });
      } catch (error) {
        reportSessionError(error);
      }
    }
    return { kind: "deleted" };
  }

  async function rotateDeletedAccountKey() {
    const replaceKey = replaceDeletedAccountKey;
    if (!replaceKey) return;
    try {
      // The captured replacement uses the shared device lock and refuses to
      // overwrite a key that another tab installed while the request was open.
      await replaceKey();
      replaceDeletedAccountKey = undefined;
    } catch (error) {
      reportSessionError(error);
      if (error instanceof SessionChangedError)
        replaceDeletedAccountKey = undefined;
    }
    notifyDeviceLogout();
  }

  const deletion = $derived.by((): AccountDeletion | undefined => {
    const ownerId = userId;
    const ownerClient = client;
    if (!ownerId || !ownerClient) return undefined;
    const api = createAccountDeletionApi({
      client: ownerClient,
      queryClient,
      userId: ownerId,
      assertCurrent() {
        throwIfAborted(lifetime.signal);
        if (userId !== ownerId || client !== ownerClient)
          throw new SessionChangedError();
      },
    });
    return {
      kind: signedInUserId ? "signed-in" : "guest",
      async review() {
        try {
          return await api.review();
        } catch (error) {
          reportSessionError(error);
          throw error;
        }
      },
      async confirm() {
        if (accountDeletionWorking || deletionToCheck || signingOut || signIn)
          return { kind: "unavailable" };
        accountDeletionWorking = true;
        try {
          await queryClient.cancelQueries({
            queryKey: activeSessionOptions({ client: ownerClient }).queryKey,
            exact: true,
          });
          const replaceKey = await ownerClient.prepareKeyReplacement();
          const device = await ownerClient.deviceReference();
          if (!device) throw new SessionChangedError();
          const result = await api.confirm(device);
          if (result.kind === "deleted")
            return await finishAccountDeletion(replaceKey);
          if (result.kind === "unconfirmed") {
            startDeletionCheck(device);
            return await checkDeletion();
          }
          return result;
        } catch (error) {
          reportSessionError(error);
          return { kind: "unavailable" };
        } finally {
          finishDeletionCheck();
        }
      },
    };
  });
  provideNotifications({
    queryClient,
    getOwner: () =>
      !embedded && userId && client ? { userId, client } : undefined,
    isOpen: () => page.route.id === "/(agora)/notifications",
    reportSessionError,
  });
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
    return {
      userId,
      // Registering the same guest does not replace their in-progress ballot.
      get accountStatus(): "guest" | "signed-in" {
        return signedInUserId === undefined ? "guest" : "signed-in";
      },
    };
  });
  provideTranslationRequests(() => participantOwner);
  const historyScope = createParticipationHistoryScope({
    account: () => {
      if (!participantOwner) return undefined;
      if (participantOwner.userId === undefined)
        return {
          kind: participantOwner.accountStatus,
          workspace: participantOwner,
        };
      return {
        kind: participantOwner.accountStatus,
        userId: participantOwner.userId,
      };
    },
    identityPending: () => identityPending,
  });
  const drafts = provideStatementDraftSession({
    guestUserId: () => guestUserId,
    signedInUserId: () => signedInUserId,
    captureGathering() {
      const guest = gatheringDrafts;
      return () => {
        gatheringDrafts = createGatheringDrafts({
          guest,
          destination: gatheringDrafts,
        });
      };
    },
    identity() {
      if (requiresReload) return "changed";
      if (logoutUnconfirmed) return "unavailable";
      if (!initialized || signingOut || verifying) return "pending";
      if (userId !== undefined) return { kind: "user", userId };
      if (
        !client ||
        session.data?.kind === "visitor" ||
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
  type ManageIntent = "login" | "signup";
  let retryManageIntent = $state<ManageIntent>();
  let signIn = $state.raw<
    Pick<WorkspaceLoginTarget, "opener" | "returnTo" | "resumeSubscription"> & {
      initialIntent?: ManageIntent;
      resumeGuestAttempt?: string;
    }
  >();
  let pendingSignup = $state.raw<ReturnType<typeof readPendingSignup>>();
  let recoveringSignup = $state(false);
  let signupRecoveryFailed = $state(false);
  let postSignInDestination: string | undefined;
  let loadingLoginButton = $state.raw<HTMLElement>();
  let gateButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let intent = 0;
  let checkingOpener: HTMLElement | undefined;
  let spinnerTimer: number | undefined;
  const loginToastId = "workspace-login";
  function cancelLogin() {
    intent++;
    retryManageIntent = undefined;
    checkingOpener = undefined;
    window.clearTimeout(spinnerTimer);
    loadingLoginButton = undefined;
    signIn = undefined;
    dismissToast(loginToastId);
  }
  beforeNavigate((navigation) => {
    if (dialogHistory?.handles(navigation)) return;
    const { from, to } = navigation;
    if (
      from?.url.href !== to?.url.href ||
      (navigation.type === "popstate" &&
        !navigation.shallow &&
        from?.route.id === manageRoute &&
        (signIn?.initialIntent ||
          retryManageIntent ||
          checkingOpener === document.body))
    ) {
      subscriptionOwner = undefined;
      if (to?.url.href !== postSignInDestination) cancelLogin();
      if (to) {
        pendingSignup = undefined;
        storePendingSignup(undefined);
      }
    }
  });

  async function finishAuthentication({
    userId,
    projectSlugId,
    returnTo,
  }: {
    userId: string;
    projectSlugId?: string;
    returnTo?: WorkspaceLoginTarget["returnTo"];
  }) {
    const active = () => signedInUserId === userId && !blocked;
    if (!active()) return;
    if (projectSlugId)
      void queryClient.invalidateQueries({
        queryKey: projectManagementQueryKey(userId),
      });
    // Keep an invitation or another access-gated destination at its exact URL.
    if (requiredIdentity || returnTo === "current") return;
    const href =
      returnTo === "organizations"
        ? organizationsHref()
        : projectSlugId
          ? managementProjectSlugHref(projectSlugId)
          : undefined;
    if (!href) return;
    const destination = new URL(href, page.url.href).href;
    const currentIntent = intent;
    if (signIn && dialogHistory && !(await dialogHistory.afterDismiss()))
      return;
    if (intent !== currentIntent || !active()) return;
    postSignInDestination = destination;
    try {
      await goto(href);
    } catch (error) {
      reportSessionError(error);
    } finally {
      if (postSignInDestination === destination)
        postSignInDestination = undefined;
    }
  }

  async function recoverSignupOnReload() {
    const pending = pendingSignup;
    if (!client || !pending || recoveringSignup) return;
    const sessionClient = client;
    recoveringSignup = true;
    try {
      const current = await queryClient.query({
        ...activeSessionOptions({ client: sessionClient }),
        staleTime: 0,
      });
      if (pendingSignup !== pending) return;
      // Another tab may have established the first guest after OTP entry.
      // The dialog reads the signed outcome once and offers a fresh code
      // when the review expired instead of retrying an expired attempt.
      if (
        current.kind === "guest" &&
        current.userId === userId &&
        (!pending.guestUserId || current.userId === pending.guestUserId)
      ) {
        signIn = {
          opener: gateButton ?? document.body,
          returnTo: pending.returnTo,
          resumeGuestAttempt: pending.attemptId,
        };
        pendingSignup = undefined;
        return;
      }
      if (pending.guestUserId && current.kind === "signed-in") {
        const outcome = await queryClient.query(
          guestOutcomeOptions({
            client: sessionClient,
            attemptId: pending.attemptId,
          }),
        );
        if (
          lifetime.signal.aborted ||
          pendingSignup !== pending ||
          current.userId !== signedInUserId
        )
          return;
        if (
          outcome.kind === "cancelled" ||
          (outcome.kind === "unavailable" &&
            current.userId !== pending.guestUserId)
        ) {
          pendingSignup = undefined;
          storePendingSignup(undefined);
          return;
        }
        if (
          (outcome.kind === "merged" || outcome.kind === "deleted") &&
          outcome.userId === current.userId
        ) {
          if (outcome.kind === "merged") {
            if (outcome.guestUserId !== pending.guestUserId) return;
            mergeStatementDrafts(outcome);
          }
          clearStatementDrafts({ kind: "user", userId: pending.guestUserId });
          pendingSignup = undefined;
          storePendingSignup(undefined);
          showGuestSignInSuccess(outcome.kind);
          void finishAuthentication({
            userId: current.userId,
            returnTo: pending.returnTo,
          });
          return;
        }
      }
      if (current.kind !== "signed-in") {
        signupRecoveryFailed = true;
        return;
      }
      const result = await queryClient.query(
        signupOutcomeOptions({
          client: sessionClient,
          userId: current.userId,
          attemptId: pending.attemptId,
        }),
      );
      if (pendingSignup !== pending || current.userId !== signedInUserId)
        return;
      pendingSignup = undefined;
      storePendingSignup(undefined);
      if (result.kind === "signup")
        void finishAuthentication({ ...result, returnTo: pending.returnTo });
    } catch (error) {
      if (pendingSignup === pending) {
        reportSessionError(error);
        signupRecoveryFailed = true;
      }
    } finally {
      recoveringSignup = false;
    }
  }

  function visibleAccountControl() {
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "button[data-workspace-account-control]",
      ),
    ).find((button) => button.getClientRects().length > 0);
  }

  async function login({
    opener,
    returnTo,
    resumeSubscription,
    afterCheck,
    initialIntent,
  }: WorkspaceLoginTarget & { initialIntent?: ManageIntent }) {
    if (
      !opener.isConnected ||
      !client ||
      !canLogin ||
      checkingOpener?.isConnected ||
      signIn
    )
      return;
    retryManageIntent = undefined;
    dismissToast(loginToastId);
    const current = ++intent;
    const hadFocus = document.activeElement === opener;
    checkingOpener = opener;
    window.clearTimeout(spinnerTimer);
    spinnerTimer = window.setTimeout(() => (loadingLoginButton = opener), 250);
    let outcome: "form" | "already-signed-in" | "unreachable";
    try {
      const status = await readSessionForLogin({ client, queryClient });
      outcome = status.kind === "signed-in" ? "already-signed-in" : "form";
    } catch (cause) {
      if (current !== intent) return;
      reportSessionError(cause);
      if (cause instanceof SessionChangedError) return;
      outcome = "unreachable";
    } finally {
      if (current === intent) {
        window.clearTimeout(spinnerTimer);
        loadingLoginButton = undefined;
        checkingOpener = undefined;
      }
    }
    function resolveFocusTarget(target: HTMLElement) {
      if (target.isConnected) return target;
      // Guest discovery replaces the visitor button. Don't reopen a dialog
      // for an unrelated control that was dismissed during the session check.
      if (
        outcome === "already-signed-in" ||
        (outcome === "form" &&
          guestUserId !== undefined &&
          target.hasAttribute("data-workspace-account-control"))
      )
        return visibleAccountControl();
      return undefined;
    }
    function present(focusTarget: HTMLElement) {
      if (current !== intent || blocked) return;
      if (outcome === "form") {
        if (!canLogin) return;
        const target = resolveFocusTarget(focusTarget);
        if (target)
          signIn = {
            opener: target,
            returnTo,
            resumeSubscription,
            initialIntent,
          };
      } else {
        if (initialIntent) {
          if (outcome === "unreachable") retryManageIntent = initialIntent;
          return;
        }
        if (hadFocus && document.activeElement === document.body) {
          // A failed device check can replace the opener with recovery UI.
          const target =
            resolveFocusTarget(focusTarget) ??
            document.getElementById("main-content");
          target?.focus({ preventScroll: true });
        }
        if (outcome === "already-signed-in" && resumeSubscription) {
          subscriptionOwner = signedInUserId;
          return;
        }
        if (outcome === "already-signed-in" && returnTo === "organizations") {
          void goto(organizationsHref());
          return;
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

  async function leaveSettingsAfterLogout(visit: string) {
    if (embedded || visit !== page.url.href || !isAccountSettingsUrl(page.url))
      return;
    try {
      await goto(manageHref(), { replace: true });
    } catch (error) {
      reportSessionError(error);
    }
  }

  async function confirmLogout({
    scope,
    visit,
  }: {
    scope: "current" | "all";
    visit: string;
  }) {
    if (
      lifetime.signal.aborted ||
      session.data?.kind === "signed-in" ||
      session.data?.kind === "guest" ||
      requiresReload
    )
      return;
    wasSignedIn = false;
    if (scope === "all")
      showSuccessToast({ id: "logout-all", message: m.sessions_all_done() });
    else if (currentLogoutOwner)
      showSuccessToast({ id: "logout-current", message: m.auth_logout_done() });
    currentLogoutOwner = undefined;
    await leaveSettingsAfterLogout(visit);
  }

  async function logoutAll({
    operationId,
    userId,
  }: {
    operationId: string;
    userId: string | undefined;
  }) {
    if (!client || signingOut || accountDeletionWorking || deletionToCheck)
      return;
    const visit = page.url.href;
    signingOut = true;
    currentLogoutOwner = undefined;
    cancelLogin();
    pendingSignup = undefined;
    storePendingSignup(undefined);
    storeLogoutOperation(operationId);
    try {
      const confirmed = await logoutEverywhere({
        client,
        userId,
        operationId,
        signal: lifetime.signal,
        onReadError: reportSessionError,
      });
      throwIfAborted(lifetime.signal);
      if (!confirmed) {
        pendingLogoutAll = operationId;
        markLogoutUnconfirmed();
        return;
      }
      pendingLogoutAll = undefined;
      storeLogoutOperation(undefined);
      logoutUnconfirmed = false;
      drafts.retireUser();
      await finishLogout(queryClient);
      await confirmLogout({ scope: "all", visit });
    } catch (error) {
      if (lifetime.signal.aborted) return;
      reportSessionError(error);
      storeLogoutOperation(undefined);
      pendingLogoutAll = undefined;
      markLogoutUnconfirmed();
    } finally {
      signingOut = false;
    }
  }

  async function logout(owner: string) {
    if (!client || signingOut || accountDeletionWorking || deletionToCheck)
      return;
    const visit = page.url.href;
    currentLogoutOwner = owner;
    signingOut = true;
    signIn = undefined;
    pendingSignup = undefined;
    if (!embedded) storePendingSignup(undefined);
    try {
      await logoutActiveSession({ client, queryClient });
      drafts.retireUser();
      await confirmLogout({ scope: "current", visit });
    } catch (cause) {
      reportSessionError(cause);
      if (!isUncertainWrite(cause)) currentLogoutOwner = undefined;
      // A dropped logout reply may have revoked this session. Hide the old
      // identity until a fresh read, without replaying the logout mutation.
      markLogoutUnconfirmed();
    } finally {
      signingOut = false;
    }
  }

  async function retryFrom(button: HTMLElement) {
    const visit = page.url.href;
    const focused = document.activeElement === button;
    const inPage = !!button.closest("main");
    await retry();
    await tick();
    // Successful recovery can remove Retry. Restore focus only in this visit.
    if (
      !focused ||
      lifetime.signal.aborted ||
      page.url.href !== visit ||
      document.activeElement !== document.body
    )
      return;
    const target = button.isConnected
      ? button
      : inPage
        ? (gateButton ?? document.getElementById("main-content"))
        : visibleAccountControl();
    target?.focus({ preventScroll: true });
  }

  async function retry() {
    if (requiresReload) {
      window.location.reload();
      return;
    }
    if (accountDeletionWorking) return;
    if (deletionToCheck || replaceDeletedAccountKey) {
      accountDeletionWorking = true;
      try {
        if (deletionToCheck) await checkDeletion();
        else await rotateDeletedAccountKey();
      } catch (error) {
        reportSessionError(error);
      } finally {
        finishDeletionCheck();
      }
      return;
    }
    if (!client || session.isFetching) return;
    if (pendingLogoutAll) {
      await logoutAll({ operationId: pendingLogoutAll, userId: undefined });
      return;
    }
    if (!logoutUnconfirmed) {
      await session.refetch();
      return;
    }
    try {
      const visit = page.url.href;
      const refreshed = await refreshActiveSession({ client, queryClient });
      logoutUnconfirmed = false;
      if (refreshed.kind === "signed-out") {
        notifyDeviceLogout();
        await confirmLogout({ scope: "current", visit });
      } else currentLogoutOwner = undefined;
    } catch (cause) {
      reportSessionError(cause);
    }
  }
  const blocked = $derived(
    requiresReload ||
      logoutUnconfirmed ||
      !!replaceDeletedAccountKey ||
      !!deletionToCheck,
  );
  // Keep the recovery control in place while a manual retry is pending.
  const initialCheckFailed = $derived(
    !session.data && session.errorUpdateCount > 0,
  );
  const identityStatus = $derived.by(() => {
    if (signingOut) return "checking";
    if (
      blocked ||
      (initialCheckFailed && client && !client.isKeyless()) ||
      (retryManageIntent && !session.isSuccess)
    )
      return "unavailable";
    return identityPending ? "checking" : "ready";
  });
  const sessionRecovery = $derived(
    !embedded && !blocked && identityStatus === "unavailable",
  );
  const canLogin = $derived(
    !embedded &&
      !!client &&
      !signedInUserId &&
      !signingOut &&
      !accountDeletionWorking &&
      !verifying &&
      !blocked,
  );
  const projectListLocale = $derived(getDisplayLocale());
  const projectListOptions = $derived.by(() => {
    const owner = embedded ? undefined : signedInUserId;
    return projectManagementQueryOptions({
      client,
      userId: owner,
      locale: projectListLocale,
      isCurrentOwner: () => signedInUserId === owner,
      onError: reportSessionError,
    });
  });
  const projectManagementList = createQuery(() => projectListOptions);

  async function refreshProjectListIfStale() {
    if (projectListOptions.queryFn === skipToken) return;
    try {
      await queryClient.query(projectListOptions);
    } catch {
      // The mounted observer exposes the failure and the section's Retry action.
    }
  }
  function resumeManageIntent() {
    const initialIntent = retryManageIntent;
    if (!initialIntent || !session.isSuccess || session.isFetching || curtain)
      return;
    retryManageIntent = undefined;
    if (canLogin && !pendingSignup && !navigating.to)
      void login({ opener: document.body, initialIntent });
  }
  $effect(resumeManageIntent);

  async function consumeLogin({
    href,
    manageIntent,
  }: {
    href: string;
    manageIntent?: ManageIntent;
  }) {
    function isCurrent(expectedHref: string) {
      return (
        !lifetime.signal.aborted &&
        page.url.href === expectedHref &&
        !navigating.to &&
        !pendingSignup &&
        !signIn
      );
    }

    const url = new URL(href);
    url.searchParams.delete("login");
    if (manageIntent) url.searchParams.delete("signup");
    await tick();
    if (!isCurrent(href)) return;
    try {
      await goto(url, { replace: true, reset: false, state: page.state });
    } catch {
      return;
    }
    if (!isCurrent(url.href)) return;
    if (manageIntent)
      await login({ opener: document.body, initialIntent: manageIntent });
    else await login({ opener: document.body, returnTo: "current" });
  }

  afterNavigate(({ from, to }) => {
    if (
      to &&
      from?.url.href !== to.url.href &&
      window.self === window.top &&
      !pendingSignup
    ) {
      const { href, searchParams } = to.url;
      const loginRequested = searchParams.get("login") === "1";
      if (to.route.id === manageRoute) {
        if (searchParams.get("signup") === "1")
          void consumeLogin({ href, manageIntent: "signup" });
        else if (loginRequested)
          void consumeLogin({ href, manageIntent: "login" });
      } else if (
        loginRequested &&
        (to.route.id === "/(agora)/activity/[conversationSlugId]" ||
          to.route.id ===
            "/(agora)/project/[projectAddress]/activity/[conversationSlugId]")
      )
        void consumeLogin({ href });
    }
    // The sidebar stays mounted. Check the cache's age on return, even if its
    // observer's stale timer hasn't run (for example after a suspended tab).
    if (from && to?.route.id === manageRoute) void refreshProjectListIfStale();
  });
  const projectListFilters = $derived.by(() => {
    if (!signedInUserId) return undefined;
    // Preserve the search on Back, only in memory for this signed-in account.
    const filters = $state<ProjectListFilters>({
      query: "",
      visibility: "all",
      access: "all",
    });
    return filters;
  });
  // Match by prefix only where not every entry has owner metadata, e.g.
  // moderation filters saved directly with setQueryData for Back navigation.
  const accountKeyFallbacks = new Set([
    "participant-username",
    "account-contacts",
    deviceSessionsKey,
    "email-settings",
    "participant-history",
    "moderation-feed",
    projectManagementSettingsKey,
    mappingDraftKey,
    gatheringDraftKey,
    prioritizingDraftKey,
    publishedQvSetupKey,
    qvResultsKey,
  ]);
  function trackPrivateQueryOwner() {
    const owner = signedInUserId;
    if (!owner) return;
    return () => {
      draftSettingsEdits.clear();
      const filters: QueryFilters = {
        predicate: ({ meta, queryKey: [key, userId] }) =>
          meta?.privateResultsUserId === owner ||
          (userId === owner &&
            typeof key === "string" &&
            accountKeyFallbacks.has(key)),
      };
      void queryClient.cancelQueries(filters);
      queryClient.removeQueries(filters);
    };
  }
  $effect(trackPrivateQueryOwner);
  provideProjectManagementList({
    get sessionRecovery() {
      return sessionRecovery ? retrySession : undefined;
    },
    get accountFilters() {
      return projectListFilters;
    },
    get projects() {
      const result = projectManagementList.data;
      if (
        !signedInUserId ||
        typeof result === "string" ||
        result !== queryClient.getQueryData(projectListOptions.queryKey)
      )
        return undefined;
      if (
        projectManagementList.isError &&
        (!isTransientReadFailure(projectManagementList.error) ||
          !result?.projects.length)
      )
        return undefined;
      return result?.projects;
    },
    get denied() {
      return projectManagementList.data === "denied";
    },
    get rechecking() {
      return projectManagementList.data === "rechecking";
    },
    get failed() {
      return (
        projectManagementList.isError || projectManagementList.data === "denied"
      );
    },
    get showRetry() {
      return (
        showReadRetry(projectManagementList) ||
        projectManagementList.data === "denied"
      );
    },
    get fetching() {
      return projectManagementList.isFetching;
    },
    get login() {
      return canLogin
        ? (target: WorkspaceLoginTarget) => void login(target)
        : undefined;
    },
    get loginOpener() {
      return loadingLoginButton;
    },
    async retry() {
      if (!signedInUserId) return { isError: true };
      const result = await projectManagementList.refetch({
        cancelRefetch: false,
      });
      return { isError: result.isError || result.data === "denied" };
    },
  });
  const profile = createQuery(() => {
    const ownerClient = client;
    return {
      queryKey: ["participant-username", userId],
      queryFn:
        userId && ownerClient && !signIn && !embedded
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
      refetchOnReconnect: true,
      staleTime: 30_000,
      gcTime: 0,
    };
  });
  const initialProfilePending = $derived(
    !!signedInUserId &&
      profile.isEnabled &&
      profile.isPending &&
      profile.errorUpdateCount === 0,
  );
  function retryUsername() {
    if (profile.isEnabled && !profile.isFetching)
      void profile.refetch({ cancelRefetch: false });
  }
  const account = $derived.by((): AccountSettingsUser | undefined => {
    const owner = signedInUserId;
    const ownerClient = client;
    if (!owner || !ownerClient) return undefined;
    return {
      userId: owner,
      get username() {
        return profile.data;
      },
      get retryUsername() {
        return showReadRetry(profile) ? retryUsername : undefined;
      },
      get usernameFetching() {
        return profile.isFetching;
      },
      settingsClient: ownerClient,
      sessionActions: {
        reportError: reportSessionError,
        logout(scope) {
          if (owner !== signedInUserId) return;
          if (scope === "current") void logout(owner);
          else
            void logoutAll({ operationId: crypto.randomUUID(), userId: owner });
        },
      },
      async readContacts(signal) {
        try {
          const status = await readDeviceLoginStatus({
            client: ownerClient,
            signal,
          });
          if (
            owner !== signedInUserId ||
            !status.isRegistered ||
            !status.isLoggedIn ||
            status.userId !== owner
          )
            throw new SessionChangedError();
          const phone = status.credentials.phone;
          return {
            email: status.credentials.email ?? undefined,
            maskedPhone: phone
              ? `+${phone.countryCallingCode} ******${String(phone.lastTwoDigits).padStart(2, "0")}`
              : undefined,
          };
        } catch (error) {
          if (!signal.aborted && signedInUserId === owner)
            reportSessionError(error);
          throw error;
        }
      },
      spokenLanguages: {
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
      },
    };
  });
  // Use only route information before the private resource is authorized.
  const protectedTitle = $derived.by(() => {
    if (isAccountSettingsUrl(page.url)) return m.settings_account_details();
    if (page.route.id?.includes("/email-updates"))
      return m.email_update_section();
    if (page.params.offerId) return m.project_ownership_review();
    if (page.params.invitationId) return m.org_review();
    if (page.params.projectSlugId) return m.collection_project();
    if (page.params.draftSlugId) return m.project_workspace_activity_draft();
    if (page.route.id === "/(agora)/notifications")
      return m.app_nav_notifications();
    if (page.route.id === "/(agora)/organizations/[organizationSlug]/members")
      return m.org_members();
    if (page.route.id === "/(agora)/organizations/[organizationSlug]/profile")
      return m.org_profile();
    if (page.route.id === "/(agora)/organizations/[organizationSlug]/settings")
      return m.org_settings();
    return m.org_mine();
  });
</script>

<svelte:window
  bind:online
  onstorage={onDeviceLogout}
  onpagehide={(event: PageTransitionEvent) => {
    if (event.persisted && (userId || session.isFetching))
      flushSync(suspendSession);
  }}
  onpageshow={(event: PageTransitionEvent) => {
    if (event.persisted && curtain) void resumeSession();
  }}
  ononline={recoverSignupOnReload}
/>

{#if curtain}
  <SessionCurtain
    failed={deletionToCheck
      ? !accountDeletionWorking
      : curtain === "failed" && !session.isFetching}
    retry={resumeSession}
  />
{/if}

{#snippet workspaceStatus()}
  {@const ended = sessionEnded && signedOut && !blocked && !signingOut}
  {#if !online || ended}
    <div
      data-keep-header-visible=""
      class="
        flex max-h-1/3 shrink-0 flex-wrap items-center justify-center gap-x-4
        overflow-auto px-3 py-1 text-sm wrap-anywhere text-ink-dark
      "
    >
      {#if !online}
        <p role="status" class="flex items-center gap-2 py-1">
          <span
            class="icon-[lucide--wifi-off] size-4 shrink-0"
            aria-hidden="true"
          ></span>
          {m.workspace_offline()}
        </p>
      {/if}
      {#if ended}
        <div class="flex items-center gap-2">
          <p role="status">{m.auth_session_ended()}</p>
          <Button
            variant="quiet"
            size="icon"
            aria-label={m.project_workspace_dismiss_notification()}
            onclick={() => {
              sessionEnded = false;
              document
                .getElementById("main-content")
                ?.focus({ preventScroll: true });
            }}
          >
            <span class="icon-[lucide--x] size-4" aria-hidden="true"></span>
          </Button>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet status(compact: boolean)}
  <div class="grid gap-1 text-sm text-ink-light">
    <span role="status" class={[compact && "sr-only"]}
      >{pendingLogoutAll
        ? m.sessions_all_unknown()
        : logoutUnconfirmed
          ? m.auth_logout_error()
          : m.auth_session_error()}</span
    >
    <Button
      variant="neutral"
      size={compact ? "icon" : "sm"}
      loading={signingOut || session.isFetching || accountDeletionWorking}
      aria-label={pendingLogoutAll ? m.sessions_check() : m.auth_retry()}
      title={pendingLogoutAll ? m.sessions_check() : m.auth_retry()}
      onclick={retry}
    >
      {#if compact}<span
          class="icon-[lucide--rotate-cw] size-4"
          aria-hidden="true"
        ></span>{:else}{pendingLogoutAll
          ? m.sessions_check()
          : m.auth_retry()}{/if}
    </Button>
    {#if pendingLogoutAll && !requiresReload && !compact}
      <Button
        variant="quiet"
        size="sm"
        disabled={signingOut || session.isFetching}
        onclick={() => {
          storeLogoutOperation(undefined);
          pendingLogoutAll = undefined;
          void retry();
        }}>{m.auth_continue()}</Button
      >
    {/if}
  </div>
{/snippet}

{#snippet retrySession(placement: "page" | "sidebar" | "compact" = "page")}
  {@const message = session.isFetching
    ? m.auth_session_checking()
    : m.auth_session_error()}
  <div
    class={[
      "flex items-center gap-2 text-sm text-ink-light",
      placement === "page" ? "flex-wrap" : "min-h-11 justify-center",
    ]}
  >
    <span role="status" class={[placement === "compact" && "sr-only"]}
      >{message}</span
    >
    <Button
      variant="neutral"
      size={placement === "page" ? "control" : "icon"}
      aria-label={m.auth_retry()}
      title={placement === "compact" ? message : m.auth_retry()}
      loading={session.isFetching}
      onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
        retryFrom(event.currentTarget)}
    >
      {#if !session.isFetching}
        <span class="icon-[lucide--rotate-cw] size-4" aria-hidden="true"></span>
      {/if}
      {#if placement === "page"}{m.auth_retry()}{/if}
    </Button>
  </div>
{/snippet}

{#snippet accountRecovery(compact: boolean)}
  <!-- Projects and private pages already offer Retry in the main content. -->
  {#if !requiredIdentity && page.route.id !== manageRoute}
    {@render retrySession(compact ? "compact" : "sidebar")}
  {/if}
{/snippet}

{#if signedInUserId}
  {#key `${signedInUserId}:${page.url.href}`}
    <LiveDeletionDialog
      bind:this={deletionDialog}
      userId={signedInUserId}
      host={deletionHost()}
    />
  {/key}
{/if}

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

{#snippet protectedContent()}
  <section
    aria-label={identityStatus === "ready" && !initialCheckFailed && client
      ? m.auth_login_required()
      : protectedTitle}
    class="grid justify-items-start gap-4 p-6"
  >
    <h1
      class="
        text-title-xs font-semibold
        md:text-title-md
      ">{protectedTitle}</h1
    >
    {#if blocked}
      {@render status(false)}
    {:else if identityStatus === "checking"}
      <LoadingStatus label={m.auth_session_checking()} />
    {:else if initialCheckFailed}
      {@render retrySession()}
    {:else if client !== undefined}
      <p class="text-sm text-ink-light">
        {page.params.offerId
          ? m.project_ownership_login_hint()
          : m.auth_login_required()}
      </p>
      <Button
        bind:ref={gateButton}
        disabled={!canLogin}
        loading={loadingLoginButton === gateButton}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
          login({ opener: event.currentTarget })}
        >{signInEntry(guestUserId !== undefined).label}</Button
      >
    {:else}
      <p role="status">{m.auth_login_unavailable()}</p>
    {/if}
  </section>
{/snippet}

{#key keepParticipantMounted ? "participant" : gateUserId}
  {@render children(
    {
      deletion,
      historyScope,
      workspaceStatus,
      sessionUnavailable: initialized && (!client || initialCheckFailed),
      retrySession:
        client && !session.isFetching ? () => void retry() : undefined,
      accountStatus:
        blocked && !signingOut
          ? status
          : sessionRecovery
            ? accountRecovery
            : identityStatus === "checking" || initialProfilePending
              ? "checking"
              : undefined,
      account,
      guest:
        guestUserId !== undefined
          ? {
              userId: guestUserId,
              username: profile.data,
              isGuest: true,
              retryUsername: profile.isError ? retryUsername : undefined,
            }
          : undefined,
      accountActions: account
        ? {
            accountSettingsHref: accountSettingsUrl({
              url: page.url,
              open: true,
            }).href,
            organizationsHref: organizationsHref(),
            logout: account.sessionActions.logout.bind(undefined, "current"),
          }
        : undefined,
      onlogin: canLogin ? (target) => void login(target) : undefined,
      loadingLoginButton,
    },
    signedInUserId,
    participantOwner,
    requiredIdentity && !gateUserId ? protectedContent : undefined,
  )}
{/key}

{#if signIn && client && !blocked}
  <SignInDialog
    {client}
    opener={signIn.opener}
    initialIntent={signIn.initialIntent}
    resumeGuestAttempt={signIn.resumeGuestAttempt}
    returnTo={signIn.returnTo}
    activeUserId={signedInUserId}
    onverifyingchange={(value: boolean) => (verifying = value)}
    onerror={reportSessionError}
    onauthenticated={(result: Parameters<typeof finishAuthentication>[0]) => {
      if (signIn?.resumeSubscription) subscriptionOwner = result.userId;
      void finishAuthentication({ ...result, returnTo: signIn?.returnTo });
    }}
    onclose={() => {
      signIn = undefined;
      storePendingSignup(undefined);
    }}
  />
{/if}
{#if pendingSignup && signupRecoveryFailed}
  <div
    class="fixed inset-e-4 bottom-4 z-30 rounded-lg bg-white p-4 shadow-lg"
    role="status"
  >
    <p>{m.auth_unconfirmed()}</p>
    <Button
      variant="neutral"
      loading={recoveringSignup}
      onclick={recoverSignupOnReload}
    >
      {m.project_create_check_again()}
    </Button>
  </div>
{/if}
<Toaster dir={getTextDirection()} />
