<script lang="ts">
  import { flushSync, onMount, type Snippet, tick } from "svelte";
  import { MediaQuery, SvelteURL } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, localizeHref } from "#lib/paraglide/runtime.js";
  import {
    afterNavigate,
    beforeNavigate,
    goto,
    type GotoOptions,
    type NavigationBase,
    onNavigate,
    snapshot,
  } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import {
    conversationTabsTop,
    createAnalysisNavigation,
    provideAnalysisNavigation,
    revealAnalysisTabs,
    revealParticipantAnalysis,
  } from "$components/agora/analysis-navigation.js";
  import {
    changeDisplayLocale,
    getDisplayLocale,
  } from "$components/shared/display-language-navigation.js";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import {
    type AccountAction,
    accountSettingsUrl,
    getAccountAction,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import {
    exploreHref,
    historyHref,
    isParticipantRoute,
    participantHistoryTarget,
  } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { provideEditorNavigation } from "$state/agora/editor-navigation.js";
  import { provideGatheringDraftEdits } from "$state/agora/gathering-draft-edits.svelte.js";
  import { discardLegacyGatheringResponses } from "$state/agora/local-participant-gathering.js";
  import { provideMappingDraftEdits } from "$state/agora/mapping-draft-edits.svelte.js";
  import { getNotifications } from "$state/agora/notifications.svelte.js";
  import { providePrioritizingDraftEdits } from "$state/agora/prioritizing-draft-edits.svelte.js";
  import {
    type ParticipantOwner,
    provideParticipantState,
  } from "$state/agora/workspace-projects.svelte.js";
  import AppShell from "$ui/agora/app-shell.svelte";
  import NavigationIcon from "$ui/agora/navigation-icon.svelte";
  import type {
    AppShellProps,
    WorkspaceNavigationItem,
  } from "$ui/agora/view-types.js";
  import WorkspaceProjectSubtitle from "$ui/agora/workspace-project-subtitle.svelte";
  import { createWorkspaceScroll } from "$ui/agora/workspace-scroll.svelte.js";
  import WorkspaceSwitcher from "$ui/agora/workspace-switcher.svelte";
  import WorkspaceSwitcherRetry from "$ui/agora/workspace-switcher-retry.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import type { ButtonNativeProps } from "$ui/shared/view-types.js";

  import ActivityPreviewDialog from "./activity-preview-dialog.svelte";
  import { provideActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import ActivitySharePopover from "./activity-share-popover.svelte";
  import { getDialogNavigation } from "./dialog-history.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import EmailUpdateLink from "./email-update-link.svelte";
  import {
    emailUpdateHref,
    liveEmailUpdateBookmark,
  } from "./email-update-navigation.js";
  import { exploreEntryState } from "./explore-entry.js";
  import { provideExploreQueries } from "./explore-queries.js";
  import ManagementEditActions from "./management-edit-actions.svelte";
  import {
    activitySettingsHref,
    activitySettingsParentHref,
    isManagementRoute,
    manageHref,
    managementConversationHref,
    managementConversationRoute,
    managementConversationTab,
    managementDraftHref,
    managementDraftRoute,
    managementEmailDetailRoute,
    managementEmailRoute,
    managementProjectRoute,
    managementProjectSlugHref,
    manageRoute,
  } from "./management-navigation.js";
  import { provideManagementToolbar } from "./management-toolbar.js";
  import { membershipHref, organizationsHref } from "./organization-links.js";
  import {
    isOrganizationRoute,
    isSameTabClick,
    organizationBackLink,
    organizationParentLink,
    previousScreenState,
    privateOrganizationEntry,
    workspaceDestinationTitle,
  } from "./organization-navigation.js";
  import { getProjectManagementList } from "./project-management-list.js";
  import PublishedActivityReview from "./published-activity-review.svelte";
  import {
    hasSurveyQuestionBookmark,
    surveyQuestionBookmark,
  } from "./ranking-source-navigation.js";
  import type { WorkspaceSessionControls } from "./view-types.js";
  import WorkspaceConversationSwitcher from "./workspace-conversation-switcher.svelte";
  import {
    backThroughWorkspaceEntries,
    previousWorkspaceEntryMatches,
  } from "./workspace-history.js";
  import {
    provideWorkspaceTitleObserver,
    type WorkspaceHeading,
  } from "./workspace-page-header.js";
  import WorkspaceSettings from "./workspace-settings.svelte";
  import { workspaceSwitcherDescription } from "./workspace-switcher-description.js";

  let {
    children: pageContent,
    auth,
    signedInUserId,
    participantOwner,
  }: {
    children: Snippet;
    auth: WorkspaceSessionControls;
    signedInUserId: string | undefined;
    participantOwner: ParticipantOwner | undefined;
  } = $props();
  const activeDialogEditor = provideEditorNavigation();
  const isDialogNavigation = getDialogNavigation();
  let previewButton = $state.raw<ButtonNativeProps["ref"]>(null);
  let shareButton = $state.raw<HTMLButtonElement | null>(null);
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const previewScopeKey = $derived(
    JSON.stringify([
      signedInUserId,
      page.route.id,
      page.params.draftSlugId,
      page.params.conversationSlugId,
    ]),
  );
  const previewScope = $derived({ key: previewScopeKey });
  const preview = provideActivityPreviewVisit(() => previewScope);
  const toolbar = provideManagementToolbar(() => activitySettings);
  const projectSlugId = $derived(
    page.params.projectSlugId ?? toolbar.projectSlugId,
  );
  const draftSave = $derived(preview.source?.draftSave);
  const savingDraft = $derived(draftSave?.operation() === "saving");
  const activityDirty = $derived(preview.dirty);
  // A denial can retire all edits without changing the URL. A new edit after
  // access returns must never revive an old prompt or its pending navigation.
  const discardScope = $derived({ visit: previewScope, dirty: activityDirty });
  let discardDecision = $state.raw<{
    scope: typeof discardScope;
    resume?: () => void;
  }>();
  const currentDiscard = $derived(
    discardDecision?.scope === discardScope ? discardDecision : undefined,
  );
  provideMappingDraftEdits(() => signedInUserId);
  provideGatheringDraftEdits(() => signedInUserId);
  providePrioritizingDraftEdits(() => signedInUserId);
  const projectManagement = getProjectManagementList();
  const isProjectList = $derived(page.route.id === manageRoute);
  const sidebarProjects = $derived(
    (projectManagement.projects ?? []).map((project, index) => ({
      value: project.projectSlugId,
      label: project.title,
      managingOrganizationNames: project.managingOrganizationNames,
      searchText: project.managingOrganizationNames.join(" "),
      description: workspaceSwitcherDescription({
        index,
        details: [
          project.access === "managing"
            ? m.project_list_managing()
            : m.project_list_moderating(),
        ],
      }),
      href: managementProjectSlugHref(project.projectSlugId),
    })),
  );
  const currentProjectLink = $derived(
    sidebarProjects.find(({ value }) => value === projectSlugId),
  );
  const readInbox = getNotifications();
  const inbox = $derived(readInbox());
  provideExploreQueries();
  const participant = $derived(isParticipantRoute(page.route.id));
  const participantConversation = $derived(
    participant && !!page.params.conversationSlugId,
  );
  const participantState = provideParticipantState({
    owner: () => participantOwner,
    scope: () => auth.historyScope(),
  });
  const participantSession = $derived(participantState.participantSession);
  const destinations = $derived(
    participantState.participationHistory.destinations,
  );
  onMount(discardLegacyGatheringResponses);

  let editorNavigationFailed = $state(false);
  let contentRef = $state.raw<HTMLElement | null>(null);
  const scroll = createWorkspaceScroll();
  const analysisNavigation = provideAnalysisNavigation(
    createAnalysisNavigation(() => participantOwner?.userId),
  );
  let analysisScrollOffset = $state(0);
  function reserveAnalysisScroll() {
    const pane = contentRef;
    if (!pane) return;
    const tabsTop = Math.ceil(conversationTabsTop(pane) ?? 0);
    analysisScrollOffset = Math.max(
      0,
      desktop.current ? tabsTop : Math.min(pane.scrollTop, tabsTop),
    );
  }
  function resizeConversation() {
    if (analysisScrollOffset > 0) reserveAnalysisScroll();
  }
  onNavigate(({ from, to }) => {
    if (
      !participantConversation ||
      !contentRef ||
      !from ||
      from.url.pathname !== to?.url.pathname ||
      to.url.searchParams.get("tab") !== "analysis"
    ) {
      analysisScrollOffset = 0;
      return;
    }
    if (desktop.current || from.url.searchParams.get("tab") !== "analysis")
      reserveAnalysisScroll();
  });
  function showAnalysisTabs() {
    if (participantConversation && desktop.current && contentRef) {
      flushSync(reserveAnalysisScroll);
      revealParticipantAnalysis(contentRef);
      return;
    }
    const tabs = contentRef?.querySelector<HTMLElement>("[data-analysis-tabs]");
    if (tabs) revealAnalysisTabs(tabs);
  }
  let compactPage = $state.raw<AppShellProps["compactPage"]>();
  let heading = $state.raw<WorkspaceHeading>();
  provideWorkspaceTitleObserver({
    getPane: () => contentRef,
    onHeading: (current) => {
      heading = current;
    },
    onChange: (page) => {
      compactPage = page;
    },
  });
  onNavigate(({ from, shallow }) => {
    if (
      shallow ||
      !from?.params ||
      !heading ||
      from.params.projectAddress?.startsWith("p_") ||
      !(
        from.params.projectAddress ||
        from.params.conversationSlugId ||
        from.params.draftSlugId ||
        from.params.organizationSlug ||
        from.route.id === managementProjectRoute
      )
    )
      return;
    destinations.rememberTitle({
      pathname: from.url.pathname,
      title: heading.title,
    });
  });
  let pendingScroll: number | undefined;
  const scrollReady = $derived(
    !isProjectList || projectManagement.projects !== undefined,
  );

  async function openCreation(opener: HTMLElement) {
    const userId = signedInUserId;
    if (!isProjectList) {
      try {
        await goto(manageHref());
      } catch {
        // A cancelled or superseded navigation must not open another editor.
        return;
      }
    }
    await tick();
    if (isProjectList && signedInUserId === userId)
      projectManagement.openCreation?.(opener);
  }

  function captureInboxOpener(focused: Element | null) {
    const row = focused?.closest<HTMLElement>("[data-notification-row]")
      ?.dataset.notificationRow;
    return row ? inbox?.captureOpener(row) : undefined;
  }
  snapshot({
    id: "workspace-content-scroll",
    capture: () => {
      const focused = document.activeElement;
      const inboxOpener = captureInboxOpener(focused);
      return {
        top: contentRef?.scrollTop ?? 0,
        inboxOpener,
        href:
          !inboxOpener &&
          focused instanceof HTMLAnchorElement &&
          contentRef?.contains(focused) &&
          !focused.pathname.includes("/project/p_")
            ? focused.getAttribute("href")
            : undefined,
        buttonLabel:
          focused instanceof HTMLButtonElement &&
          focused.closest("header") &&
          !focused.closest("[data-linked-opinion]")
            ? focused.getAttribute("aria-label")
            : undefined,
      };
    },
    restore: (saved) => {
      const { top } = saved;
      scroll.restore(top);
      if (contentRef && scrollReady) {
        contentRef.scrollTop = top;
        pendingScroll = undefined;
      } else {
        pendingScroll = top;
      }
      void restoreWorkspaceOpener(saved);
    },
    reset: () => {
      // A new shallow entry (such as the survey sheet) has no snapshot yet,
      // but still displays the current page in the same scroll pane.
      if (page.shallow) return;
      pendingScroll = undefined;
      const from = navigating.from?.url;
      if (contentRef && from?.pathname === page.url.pathname) {
        const fromAnalysis = from.searchParams.get("tab") === "analysis";
        const toAnalysis = page.url.searchParams.get("tab") === "analysis";
        if (
          navigating.type === "goto" &&
          ((participantConversation && fromAnalysis && toAnalysis) ||
            (isManagedConversation && page.params.section === "analysis"))
        ) {
          // Keep the report in place unless a control requests scrolling.
          if (
            participantConversation &&
            desktop.current &&
            from.searchParams.get("checkpoint") !==
              page.url.searchParams.get("checkpoint")
          )
            revealParticipantAnalysis(contentRef);
          return;
        }
        if (
          participantConversation &&
          (fromAnalysis ? !page.url.search && !page.url.hash : toAnalysis)
        ) {
          analysisNavigation.switchParticipantTab({
            pane: contentRef,
            url: page.url,
            alignAnalysis: desktop.current && navigating.type !== "popstate",
          });
          return;
        }
      }
      if (contentRef) {
        const top =
          page.state.exploreShelf?.top ?? page.state.exploreLandingTop ?? 0;
        scroll.restore(top);
        contentRef.scrollTop = top;
      }
    },
  });
  async function restoreWorkspaceOpener({
    href,
    buttonLabel,
    inboxOpener,
  }: {
    href?: string | null;
    buttonLabel?: string | null;
    inboxOpener?: string;
  }) {
    if (!href && !buttonLabel && !inboxOpener) return;
    await tick();
    if (
      preview.open ||
      preview.focusTarget === "preview" ||
      (previewButton && document.activeElement === previewButton)
    )
      return;
    const notificationRow = inboxOpener && inbox?.resolveOpener(inboxOpener);
    const row = notificationRow
      ? contentRef?.querySelector<HTMLElement>(
          `[data-notification-row="${CSS.escape(notificationRow)}"]`,
        )
      : undefined;
    const opener = inboxOpener
      ? (row?.querySelector<HTMLElement>("a") ?? row)
      : href
        ? contentRef?.querySelector<HTMLElement>(
            `a[href="${CSS.escape(href)}"]`,
          )
        : buttonLabel &&
          document.querySelector<HTMLElement>(
            `header button[aria-label="${CSS.escape(buttonLabel)}"]`,
          );
    if (opener) opener.focus({ preventScroll: true });
  }
  $effect(() => {
    const element = contentRef;
    if (scrollReady && element && pendingScroll !== undefined) {
      element.scrollTop = pendingScroll;
      pendingScroll = undefined;
    }
  });

  const isExplore = $derived(
    page.route.id?.startsWith("/(agora)/explore") === true,
  );
  const isManagedDraft = $derived(page.route.id === managementDraftRoute);
  const isManagedConversation = $derived(
    page.route.id === managementConversationRoute,
  );
  const activityTab = $derived(
    managementConversationTab({ section: page.params.section, url: page.url }),
  );
  const activitySettings = $derived(
    signedInUserId && page.params.section !== "settings" && preview.source
      ? isManagedDraft && page.params.draftSlugId
        ? managementDraftHref(page.params.draftSlugId, "settings")
        : isManagedConversation && page.params.conversationSlugId
          ? activitySettingsHref({
              conversationSlugId: page.params.conversationSlugId,
              tab: activityTab,
              search: page.url.search,
            })
          : undefined
      : undefined,
  );
  async function followWorkspaceRoute({
    url,
    options,
  }: {
    url: URL | string;
    options: GotoOptions;
  }) {
    const origin = page.url.href;
    try {
      await goto(url, options);
    } catch {
      // A newer navigation owns the screen and its focus.
      if (page.url.href === origin && !navigating.type && !currentDiscard)
        editorNavigationFailed = true;
    }
  }
  function openActivitySettings({
    href,
    hash = "",
  }: {
    href: string;
    hash?: string;
  }) {
    if (href !== activitySettings || editorBusy || navigating.type) return;
    void followWorkspaceRoute({
      url: href + hash,
      options: { reset: false, state: previousScreenState(page.route.id) },
    });
  }
  const publishedSave = $derived(
    isManagedConversation &&
      !!signedInUserId &&
      (preview.publishedDirty || preview.publishedBusy),
  );
  const showSave = $derived(
    publishedSave || (!!draftSave && (activityDirty || savingDraft)),
  );
  const showActivityActions = $derived(
    publishedSave ||
      (isManagedDraft &&
        !!activitySettings &&
        (showSave || (!activityDirty && !!preview.publicationOpener))),
  );
  const editorBusy = $derived(preview.draftBusy || preview.publishedBusy);
  const saveDisabled = $derived(
    editorBusy ||
      (publishedSave
        ? preview.publishedDisabled
        : !draftSave || draftSave.disabled()),
  );
  function saveActivity() {
    if (!activityDirty || saveDisabled || currentDiscard || navigating.type)
      return;
    if (publishedSave) preview.reviewPublished();
    else draftSave?.save();
  }
  function discardActivityChanges() {
    if (!currentDiscard || editorBusy || !activityDirty) return;
    const { resume } = currentDiscard;
    discardDecision = undefined;
    preview.discard();
    if (resume) resume();
    else preview.requestFocus(preview.available ? "preview" : "settings");
  }
  function restoreHeaderFocus(controlType: "preview" | "settings") {
    return (control: HTMLElement) => {
      const target = preview.focusTarget;
      if (
        (target === "share" ? "settings" : target) !== controlType ||
        !activitySettings ||
        (target === "preview" && !preview.available)
      )
        return;
      // Wait until the closing editor has released its focus scope, including
      // when Keep returns from the settings route and remounts this control.
      const frame = requestAnimationFrame(() => {
        if (preview.focusTarget !== target || !control.isConnected) return;
        const opener =
          target === "share" && shareButton ? shareButton : control;
        opener.focus({ preventScroll: true });
        if (document.activeElement === opener) preview.finishFocus();
      });
      return () => {
        cancelAnimationFrame(frame);
      };
    };
  }
  const restoreEye = restoreHeaderFocus("preview");
  const restoreSettings = restoreHeaderFocus("settings");
  const activeProjectHref = $derived(
    projectSlugId ? managementProjectSlugHref(projectSlugId) : undefined,
  );
  const active = $derived<AppShellProps["active"]>(
    isOrganizationRoute(page.route.id)
      ? "organizations"
      : page.route.id === "/(agora)/notifications"
        ? "notifications"
        : page.route.id === "/(agora)/history" ||
            (participant && !page.state.exploreOrigin)
          ? "history"
          : isExplore || participant
            ? "explore"
            : activeProjectHref
              ? { projectHref: activeProjectHref }
              : isManagementRoute(page.route.id)
                ? "projects"
                : "home",
  );
  const isProjectDetail = $derived(
    page.params.projectSlugId !== undefined ||
      isManagedDraft ||
      isManagedConversation,
  );
  const isEmailUpdates = $derived(
    page.route.id === managementEmailRoute ||
      page.route.id === managementEmailDetailRoute,
  );
  const projectsHref = $derived(manageHref());
  const settingsParentHref = $derived.by(() => {
    if (isManagedDraft && page.params.draftSlugId)
      return managementDraftHref(page.params.draftSlugId);
    if (isManagedConversation && page.params.conversationSlugId) {
      if (page.params.section === "settings")
        return activitySettingsParentHref({
          conversationSlugId: page.params.conversationSlugId,
          tab: activityTab,
          search: page.url.search,
        });
      return managementConversationHref(page.params.conversationSlugId);
    }
    return projectsHref;
  });
  function previousScreenLink() {
    const token = page.state.previousInvitation;
    const href =
      participant && token ? destinations.get(token)?.href : undefined;
    return organizationBackLink({
      origin: href ? { href, source: "project" } : page.state.previousScreen,
      observedPush: true,
      replace: (url) => goto(url, { replace: true }),
    });
  }
  function followGuardedBack({
    follow,
    leavingPreviewVisit,
  }: {
    follow: () => void | Promise<void>;
    leavingPreviewVisit: boolean;
  }) {
    const entry = page.url.href;
    const session = participantSession;
    void continueAfterEditor(
      {
        kind: "back",
        follow,
        isCurrent: () =>
          entry === page.url.href && session === participantSession,
      },
      leavingPreviewVisit,
    );
  }
  function workspaceBack({
    href,
    label,
    state,
  }: {
    href: string;
    label: string;
    state?: () => GotoOptions["state"];
  }) {
    const origin = previousScreenLink();
    const originPath = origin && new URL(origin.href).pathname;
    const previous =
      isManagedConversation &&
      page.params.section !== "settings" &&
      originPath &&
      (originPath === settingsParentHref ||
        originPath.startsWith(`${settingsParentHref}/`))
        ? undefined
        : origin;
    const previousPath = previous?.href.slice(page.url.origin.length);
    const link = previous ?? {
      href,
      label,
      destination: label,
      follow: () => goto(href, { replace: true, state: state?.() }),
    };
    return {
      ...link,
      href: previousPath?.startsWith("//")
        ? (previous?.href ?? href)
        : (previousPath ?? href),
      onclick(event: MouseEvent) {
        if (!isSameTabClick(event)) return;
        event.preventDefault();
        if (!previous && (isManagedDraft || isManagedConversation))
          followGuardedBack({
            follow: link.follow,
            leavingPreviewVisit: page.params.section !== "settings",
          });
        else void link.follow();
      },
    };
  }
  const backTarget = $derived.by(() => {
    const previous = page.state.activityAnalysisPrevious;
    const previousPath = previous?.split(/[?#]/, 1)[0];
    if (
      previous?.startsWith("/") &&
      !previous.startsWith("//") &&
      (isProjectDetail || participantConversation) &&
      !(
        isManagedConversation &&
        (previousPath === settingsParentHref ||
          previousPath?.startsWith(`${settingsParentHref}/`))
      )
    ) {
      const href = page.url.origin + previous;
      const label = m.participant_activity_back();
      return {
        href,
        label,
        destination: label,
        onclick(event: MouseEvent) {
          if (!isSameTabClick(event)) return;
          event.preventDefault();
          if (
            previousWorkspaceEntryMatches({
              matches: (url) => url.href === href,
              fallback: true,
            })
          )
            history.back();
          else
            void followWorkspaceRoute({
              url: href,
              options: { replace: true },
            });
        },
      };
    }
    if (isOrganizationRoute(page.route.id)) {
      const { organizationSlug } = page.params;
      const isSection =
        page.route.id === "/(agora)/organizations/[organizationSlug]/members" ||
        page.route.id === "/(agora)/organizations/[organizationSlug]/profile" ||
        page.route.id === "/(agora)/organizations/[organizationSlug]/settings";
      const root = page.route.id === "/(agora)/organizations";
      const isInvitationReview =
        page.route.id === "/(agora)/invitations/[invitationId]" ||
        page.route.id === "/(agora)/invitations/project-ownership/[offerId]";
      const parent = organizationParentLink({
        origin: page.state.organizationOrigin,
        observedPush: !!page.state.organizationOrigin,
        replace: (href) => goto(href, { replace: true }),
        href:
          isSection && organizationSlug
            ? membershipHref(organizationSlug)
            : root
              ? projectsHref
              : isInvitationReview
                ? `${organizationsHref()}?tab=invitations`
                : organizationsHref(),
        label: isSection
          ? m.org_view()
          : root
            ? m.app_nav_projects()
            : m.org_mine(),
      });
      return {
        ...parent,
        onclick(event: MouseEvent) {
          if (!isSameTabClick(event)) return;
          event.preventDefault();
          followGuardedBack({
            follow: parent.follow,
            leavingPreviewVisit: true,
          });
        },
      };
    }
    if (isExplore && page.route.id !== "/(agora)/explore") {
      if (page.params.organizationSlug) {
        const origin = organizationBackLink({
          origin: page.state.organizationOrigin,
          observedPush: !!page.state.organizationOrigin,
          replace: (href) => goto(href, { replace: true }),
        });
        if (origin) return origin;
      }
      return workspaceBack({ href: exploreHref(), label: m.app_nav_explore() });
    }
    if (participant) {
      if (participantConversation && heading?.parentHref)
        return workspaceBack({
          href: heading.parentHref,
          label: heading.parentTitle ?? m.collection_project(),
        });
      const target = participantHistoryTarget(page.params);
      return workspaceBack({
        href: historyHref(target?.tab),
        label: m.app_nav_history(),
        state: target
          ? () => ({
              historyTarget: destinations.remember({
                href: target.href,
                title: target.tab === "projects" ? heading?.title : undefined,
              }),
            })
          : undefined,
      });
    }
    if (!isProjectDetail) return undefined;
    if (isEmailUpdates && signedInUserId && page.params.projectSlugId) {
      const { projectSlugId, updateSlugId, view } = page.params;
      const bookmark = liveEmailUpdateBookmark({
        projectSlugId,
        searchParams: page.url.searchParams,
        view: updateSlugId ?? view,
      });
      if (!bookmark)
        return workspaceBack({
          href: projectsHref,
          label: m.app_nav_projects(),
        });
      const activity = bookmark.scope.conversationSlugId;
      const previous = previousScreenLink();
      const detailOrCompose = updateSlugId !== undefined || view === "new";
      const href = detailOrCompose
        ? emailUpdateHref(bookmark.scope)
        : activity
          ? managementConversationHref(activity)
          : managementProjectSlugHref(projectSlugId);
      const label =
        previous?.label ??
        (detailOrCompose
          ? m.email_update_sent()
          : activity
            ? (heading?.parentTitle ?? m.collection_activity())
            : m.collection_project());
      return {
        href: previous?.href ?? href,
        label,
        destination: label,
        onclick: followEmailUpdateBack,
      };
    }
    if (page.params.section === "settings")
      return workspaceBack({
        href: settingsParentHref,
        label: m.participant_activity_back(),
      });
    if ((isManagedConversation || isManagedDraft) && activeProjectHref)
      return workspaceBack({
        href: activeProjectHref,
        label: m.collection_project(),
      });
    return workspaceBack({ href: projectsHref, label: m.app_nav_projects() });
  });
  const back = $derived.by(() => {
    if (!backTarget) return;
    const url = new URL(backTarget.href, page.url.href);
    const { pathname } = url;
    const currentTitle =
      pathname === activeProjectHref && projectSlugId
        ? (currentProjectLink?.label ?? toolbar.projectTitle(projectSlugId))
        : pathname === page.url.pathname
          ? heading?.title
          : undefined;
    const parentTitle =
      (participantConversation &&
        (page.state.previousScreen?.source === "project" ||
          page.state.previousInvitation)) ||
      (page.params.organizationSlug &&
        pathname === membershipHref(page.params.organizationSlug)) ||
      (isEmailUpdates && pathname.includes("/manage/activity/"))
        ? heading?.parentTitle
        : undefined;
    const label = workspaceDestinationTitle({
      url,
      observed: currentTitle ?? destinations.title(pathname) ?? parentTitle,
      fallback: backTarget.destination,
    });
    return { ...backTarget, label, destination: label };
  });

  // Add email can be reached from either Account details or Email updates.
  const accountParent = $derived.by(() => {
    const url = page.url;
    if (getAccountAction(url) === "add-email") {
      const updates = accountSettingsUrl({
        url,
        open: true,
        action: "email-updates",
      });
      if (page.state.accountSettingsPrevious === updates.href) return updates;
    }
    return accountSettingsUrl({ url, open: true });
  });

  type NavigationDestination =
    | { kind: "email-update-back"; href: string; isCurrent: () => boolean }
    | {
        kind: "back";
        follow: () => void | Promise<void>;
        isCurrent: () => boolean;
      }
    | {
        kind: "route";
        url: URL;
        options: Pick<GotoOptions, "state" | "persistState"> | undefined;
      }
    | { kind: "document"; url: URL; rel: string; referrerPolicy: string }
    | { kind: "history"; delta: number };
  async function followDestination(target: NavigationDestination) {
    if (target.kind === "back") {
      if (target.isCurrent()) await target.follow();
    } else if (target.kind === "history") history.go(target.delta);
    else if (target.kind === "email-update-back") {
      if (!target.isCurrent()) return;
      const previous = previousScreenLink();
      if (previous) await previous.follow();
      else await goto(target.href, { replace: true });
    } else if (target.kind === "route") {
      await goto(target.url, target.options);
    } else {
      // Do not redispatch the original click handlers or weaken referrer policy.
      const link = document.createElement("a");
      link.href = target.url.href;
      link.target = "_self";
      link.rel = target.rel;
      link.referrerPolicy = target.referrerPolicy;
      link.click();
    }
  }
  async function continueAfterEditor(
    target: NavigationDestination,
    leavingPreviewVisit = true,
  ) {
    // Let the closed editor unregister and release its focus scope. Ask each
    // remaining layer before replaying: in particular, history.go is async
    // and must not run once per editor or skip past the intended entry.
    await tick();
    if (preview.draftBusy || ("isCurrent" in target && !target.isCurrent()))
      return;
    const next = navigationGuard(leavingPreviewVisit);
    if (next) {
      next.requestClose(() => {
        void continueAfterEditor(target, leavingPreviewVisit);
      });
    } else {
      try {
        await followDestination(target);
      } catch {
        editorNavigationFailed = true;
      }
    }
  }
  function navigationGuard(leavingPreviewVisit: boolean) {
    // Close any nested editor first. Kept values are a page-level decision,
    // including when the editor that supplied them is already closed.
    const needsDecision = leavingPreviewVisit && activityDirty;
    return (
      activeDialogEditor(needsDecision) ??
      (needsDecision
        ? {
            requestClose(afterClose: () => void) {
              if (!currentDiscard)
                discardDecision = { scope: discardScope, resume: afterClose };
            },
          }
        : undefined)
    );
  }
  function followEmailUpdateBack(event: MouseEvent) {
    const link = event.currentTarget;
    if (!isSameTabClick(event) || !(link instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    const session = participantSession;
    const origin = page.url.href;
    void continueAfterEditor({
      kind: "email-update-back",
      href: link.href,
      isCurrent: () =>
        session === participantSession && origin === page.url.href,
    });
  }
  // Survey bookmarks can open Settings directly on Analysis.
  function returningFromSurveySettings({ type, from, to }: NavigationBase) {
    return (
      type === "goto" &&
      from?.route.id === managementConversationRoute &&
      from.params?.section === "analysis" &&
      hasSurveyQuestionBookmark(from.url) &&
      to?.params?.section === "analysis" &&
      !hasSurveyQuestionBookmark(to.url)
    );
  }
  beforeNavigate((navigation) => {
    if (isDialogNavigation(navigation)) return;
    if (preview.draftBusy) {
      navigation.cancel();
      return;
    }
    const { from, to } = navigation;
    // Onboarding may be above a suspended, dirty statement editor. A
    // same-URL sheet transition doesn't leave that editor or its draft.
    if (
      participantConversation &&
      navigation.shallow &&
      from?.url.href === to?.url.href
    )
      return;
    const sameActivity =
      from?.params?.conversationSlugId !== undefined &&
      from.params.conversationSlugId === to?.params?.conversationSlugId &&
      from.route.id === to.route.id &&
      from.params.projectAddress === to.params.projectAddress;
    const fromAnalysis =
      from?.params?.section === "analysis" ||
      (participantConversation &&
        from?.url.searchParams.get("tab") === "analysis");
    const toAnalysis =
      to?.params?.section === "analysis" ||
      (participantConversation &&
        to?.url.searchParams.get("tab") === "analysis");
    if (from && fromAnalysis && !toAnalysis && !navigation.willUnload) {
      analysisNavigation.rememberVisit({
        url: from.url,
        top: contentRef?.scrollTop ?? 0,
      });
    }

    const activityMainTabLink =
      navigation.type === "link" &&
      sameActivity &&
      (from.params?.section === undefined ||
        from.params.section === "analysis") &&
      (to.params?.section === undefined || to.params.section === "analysis") &&
      !to.url.hash &&
      (toAnalysis
        ? [...to.url.searchParams.keys()].every((key) => key === "tab")
        : !to.url.search);
    if (activityMainTabLink && fromAnalysis) {
      if (toAnalysis) {
        navigation.cancel();
        showAnalysisTabs();
        return;
      }
      navigation.cancel();
      const previous = page.state.activityAnalysisPrevious;
      if (
        previous?.split(/[?#]/, 1)[0] === to.url.pathname &&
        previousWorkspaceEntryMatches({
          matches: (url) => url.href === location.origin + previous,
          fallback: true,
        })
      ) {
        history.back();
      } else {
        void followWorkspaceRoute({
          url: to.url,
          options: {
            replace: true,
            state:
              participantConversation && !previous ? page.state : undefined,
          },
        });
      }
      return;
    }
    const fromProjectInvitation =
      from?.params?.projectAddress?.startsWith("p_") === true;
    if (
      navigation.type === "link" &&
      from &&
      to &&
      from.url.href !== to.url.href &&
      to.url.href ===
        accountSettingsUrl({
          url: from.url,
          open: true,
          action: getAccountAction(to.url),
        }).href
    ) {
      navigation.cancel();
      void goto(to.url, {
        reset: false,
        persistState: true,
        state: {
          ...page.state,
          dialogVisit: undefined,
          ...(fromProjectInvitation
            ? {}
            : {
                accountSettingsPrevious: from.url.href,
                accountSettingsBase: isAccountSettingsUrl(from.url)
                  ? page.state.accountSettingsBase
                  : from.url.href,
              }),
        },
      });
      return;
    }
    const staysInPreviewVisit =
      !navigation.willUnload &&
      from?.route.id === to?.route.id &&
      ((from?.route.id === managementDraftRoute &&
        from.params?.draftSlugId !== undefined &&
        from.params.draftSlugId === to?.params?.draftSlugId) ||
        (from?.route.id === managementConversationRoute &&
          from.params?.conversationSlugId !== undefined &&
          from.params.conversationSlugId === to?.params?.conversationSlugId));
    // Opening or closing AI usage keeps the statement editor mounted. Only
    // skip the discard prompt when the rest of the URL is exactly the same.
    if (
      staysInPreviewVisit &&
      (getAccountAction(from.url) === "ai-usage" ||
        getAccountAction(to.url) === "ai-usage") &&
      accountSettingsUrl({ url: from.url, open: false }).href ===
        accountSettingsUrl({ url: to.url, open: false }).href
    )
      return;
    const dialogEditor = navigationGuard(!staysInPreviewVisit);
    const originState =
      privateOrganizationEntry(navigation) ??
      exploreEntryState({ navigation, top: contentRef?.scrollTop ?? 0 });
    const analysisLink =
      navigation.type === "link" &&
      !navigation.willUnload &&
      from &&
      to &&
      ((activityMainTabLink && !fromAnalysis && toAnalysis) ||
        (from.url.pathname !== to.url.pathname &&
          ((to.route.id === managementConversationRoute &&
            to.params?.section === "analysis") ||
            (to.route.id === managementProjectRoute &&
              surveyQuestionBookmark(to.url)))));
    const observedPush =
      navigation.type === "link" &&
      !navigation.willUnload &&
      from &&
      to &&
      from.url.href !== to.url.href &&
      (isManagementRoute(to.route.id) ||
        to.route.id?.startsWith("/(agora)/explore") ||
        isParticipantRoute(to.route.id))
        ? previousScreenState(from.route.id)
        : undefined;
    const state = analysisLink
      ? {
          ...originState,
          ...observedPush,
          activityAnalysisPrevious: location.href.slice(location.origin.length),
        }
      : originState || observedPush
        ? { ...originState, ...observedPush }
        : undefined;
    // Only an opaque in-memory reference may follow a private project link.
    const previousInvitation =
      observedPush?.previousScreen &&
      fromProjectInvitation &&
      to &&
      isParticipantRoute(to.route.id) &&
      from.url.pathname !== to.url.pathname
        ? destinations.remember({ href: observedPush.previousScreen.href })
        : undefined;
    const options = previousInvitation
      ? { state: { previousInvitation } }
      : state && !fromProjectInvitation
        ? { state, persistState: !analysisLink }
        : undefined;
    if (!dialogEditor) {
      if (options && to) {
        navigation.cancel();
        if (
          activitySettings &&
          to.url.href ===
            new URL(activitySettings + to.url.hash, page.url.href).href
        ) {
          openActivitySettings({ href: activitySettings, hash: to.url.hash });
        } else if (activityMainTabLink && toAnalysis) {
          const destination = new SvelteURL(to.url);
          const top = analysisNavigation.restoreVisit(destination);
          if (participantConversation) {
            void followWorkspaceRoute({ url: destination, options });
            return;
          }
          const followAnalysis = async () => {
            await followWorkspaceRoute({ url: destination, options });
            if (page.url.href !== destination.href || navigating.type) return;
            if (top !== undefined && contentRef)
              contentRef.scrollTo({ top, behavior: "instant" });
            else showAnalysisTabs();
          };
          void followAnalysis();
        } else {
          void followWorkspaceRoute({ url: to.url, options });
        }
      }
      return;
    }
    if (navigation.type === "leave") {
      navigation.cancel(); // Kit requests the browser's native unload prompt.
      return;
    }
    if (!to) return;
    const guardDestination = (target: NavigationDestination) => {
      navigation.cancel();
      editorNavigationFailed = false;
      dialogEditor.requestClose(() => {
        void continueAfterEditor(target, !staysInPreviewVisit);
      });
    };
    // Kit marks itself as navigating before a full-reload link unloads. If a
    // native prompt then cancels the unload, Kit skips the next beforeNavigate.
    // Decide here for links; use the native prompt for browser reload/close.
    if (navigation.type === "popstate") {
      guardDestination({ kind: "history", delta: navigation.delta });
    } else if (navigation.willUnload) {
      if (
        navigation.type === "link" &&
        ["http:", "https:"].includes(to.url.protocol)
      ) {
        const link = navigation.event
          .composedPath()
          .find((node) => node instanceof HTMLAnchorElement);
        guardDestination({
          kind: "document",
          url: to.url,
          rel: link?.rel ?? "noreferrer",
          referrerPolicy: link?.referrerPolicy ?? "",
        });
      } else navigation.cancel();
    } else
      guardDestination({
        kind: "route",
        url: to.url,
        options,
      });
  });
  afterNavigate((navigation) => {
    const { from, to } = navigation;
    editorNavigationFailed = false;
    // The source is already bound to this account and activity. A settings
    // return can finish after the facilitator has opened its setup preview.
    if (
      from?.params &&
      (from.params.section === "settings" ||
        returningFromSurveySettings(navigation)) &&
      to?.params?.section !== "settings" &&
      from.route.id === to?.route.id &&
      (isManagedDraft || isManagedConversation) &&
      from.params.draftSlugId === to.params?.draftSlugId &&
      from.params.conversationSlugId === to.params?.conversationSlugId &&
      !preview.open &&
      document.activeElement !== previewButton &&
      preview.focusTarget !== "preview"
    )
      preview.requestFocus(
        from.url.hash === "#visibility" ? "share" : "settings",
      );
  });

  const dir = $derived(getTextDirection());
  const notificationsLink = $derived<WorkspaceNavigationItem | undefined>(
    inbox && {
      id: "notifications",
      label: m.app_nav_notifications(),
      icon: "bell",
      group: "updates",
      // The API counts unread rows on the newest page, not across the inbox.
      badge:
        inbox.badgeCount > 9
          ? `${formatExactAmount(9)}+`
          : inbox.badgeCount > 0
            ? formatExactAmount(inbox.badgeCount)
            : undefined,
      destination: {
        kind: "link",
        href: localizeHref(resolve("/(agora)/notifications")),
      },
    },
  );
  const navigation = $derived([
    {
      id: "projects",
      label: m.app_nav_projects(),
      icon: "folder",
      group: "facilitate",
      destination: { kind: "link", href: projectsHref },
    },
    {
      id: "history",
      label: m.app_nav_history(),
      icon: "history",
      group: "participate",
      destination: { kind: "link", href: historyHref() },
    },
    {
      id: "explore",
      label: m.app_nav_explore(),
      icon: "explore",
      group: "participate",
      destination: { kind: "link", href: exploreHref() },
    },
    ...(notificationsLink ? [notificationsLink] : []),
  ] satisfies AppShellProps["navigation"]);
</script>

{#snippet participantActions()}
  <LanguageSwitcher variant="header" />
{/snippet}

{#snippet managementHeader()}
  <!-- A popup and its search belong to one location, including Back/Forward. -->
  {#key `${signedInUserId}:${page.url.pathname}`}
    {#if isManagedDraft && page.params.draftSlugId}
      <WorkspaceConversationSwitcher
        {dir}
        target={{ draftSlugId: page.params.draftSlugId }}
        compactTitle={compactPage?.title}
      />
    {:else if isManagedConversation && page.params.conversationSlugId}
      <WorkspaceConversationSwitcher
        {dir}
        target={{
          conversationSlugId: page.params.conversationSlugId,
          section: activityTab,
        }}
        compactTitle={compactPage?.title}
      />
    {:else}
      {#if currentProjectLink}
        <WorkspaceSwitcher
          current={currentProjectLink}
          {dir}
          heading={m.app_nav_projects()}
          searchLabel={m.project_create_search()}
          noResultsLabel={m.project_create_search_empty()}
          triggerLabel={m.project_workspace_switch_project({
            title: currentProjectLink.label,
          })}
          items={sidebarProjects}
        >
          {#snippet icon()}<NavigationIcon name="folder" {dir} />{/snippet}
          {#snippet itemDescription(project: (typeof sidebarProjects)[number])}
            <WorkspaceProjectSubtitle
              description={project.description}
              managingOrganizationNames={project.managingOrganizationNames}
            />
          {/snippet}
        </WorkspaceSwitcher>
      {:else if compactPage}
        <bdi class="min-w-0 truncate">{compactPage.title}</bdi>
      {:else if projectManagement.fetching && !projectManagement.showRetry}
        <Skeleton class="h-6 w-36 max-w-full" />
      {/if}
      {#if projectManagement.showRetry}
        <WorkspaceSwitcherRetry
          label={m.app_nav_projects()}
          loading={projectManagement.fetching}
          onretry={() => void projectManagement.retry()}
        />
      {/if}
    {/if}
  {/key}
{/snippet}

{#snippet activityActions()}
  <div
    class="
      flex min-w-0 items-center gap-1
      md:gap-2
    "
  >
    {#if showSave}
      <ManagementEditActions
        scope={publishedSave ? "published" : "draft"}
        {saveDisabled}
        saving={savingDraft}
        discardDisabled={editorBusy}
        onsave={saveActivity}
        ondiscard={() => {
          if (editorBusy || !activityDirty || currentDiscard || navigating.type)
            return;
          discardDecision = { scope: discardScope };
        }}
      />
    {:else}
      {@render preview.publicationOpener?.()}
    {/if}
  </div>
{/snippet}

{#snippet activityToolbar()}
  {@const conversationSlugId = page.params.conversationSlugId}
  {#if activitySettings}
    <Button
      {@attach restoreEye}
      variant="neutral"
      size="icon"
      bind:ref={previewButton}
      aria-haspopup="dialog"
      aria-label={m.activity_preview_title()}
      title={m.activity_preview_title()}
      disabled={!preview.available || editorBusy}
      onclick={() => {
        preview.show();
      }}><Icon name="eye" /></Button
    >
    <Button
      {@attach restoreSettings}
      href={activitySettings}
      size="icon"
      variant="neutral"
      aria-haspopup="dialog"
      aria-label={m.conversation_settings_title()}
      title={m.conversation_settings_title()}
      disabled={editorBusy || preview.source?.settingsDisabled?.()}
      ><span class="icon-[lucide--sliders-horizontal] size-5" aria-hidden="true"
      ></span></Button
    >
    {#if conversationSlugId && projectSlugId && !showSave}
      <EmailUpdateLink
        {projectSlugId}
        {conversationSlugId}
        view="new"
        shortcut
      />
    {/if}
    {#if conversationSlugId && toolbar.activityShare?.conversationSlugId === conversationSlugId && !showSave}
      <ActivitySharePopover
        activity={toolbar.activityShare}
        settingsHref={activitySettings}
        bind:triggerRef={shareButton}
      />
    {/if}
  {/if}
  {#if showActivityActions}
    {@render activityActions()}
  {/if}
{/snippet}

<svelte:window onresize={resizeConversation} />

{#if navigating.from && navigating.to && !navigating.willUnload && navigating.from.url.pathname !== navigating.to.url.pathname}
  <LoadingStatus
    variant="navigation"
    delayMs={200}
    label={m.workspace_page_loading()}
  />
{/if}

<div
  {dir}
  style:--analysis-scroll-offset={`${analysisScrollOffset}px`}
  class={[
    "flex h-(--viewport-height) min-h-80 flex-col",
    {
      "[--app-shell-content-background:var(--sky-white)]": isProjectDetail,
    },
  ]}
>
  {#if editorNavigationFailed}
    <p class="m-0 px-6 py-2 text-red-darkest" role="alert">
      {m.authoring_action_failed()}
    </p>
  {/if}
  <div class="@container min-h-0 flex-1 text-ink-dark">
    <WorkspaceSettings
      {dir}
      account={auth.account}
      deletion={auth.deletion}
      accountLocation={isAccountSettingsUrl(page.url)}
      accountAction={getAccountAction(page.url)}
      fromEmailUpdates={getAccountAction(accountParent) === "email-updates"}
      accountHref={(action: AccountAction | undefined) =>
        accountSettingsUrl({ url: page.url, open: true, action }).href}
      onbackToAccount={({ fromPhoneCode, fromLocalDesktopSettings }) => {
        if (fromLocalDesktopSettings) {
          const base = accountSettingsUrl({ url: page.url, open: false });
          if (
            page.state.accountSettingsPrevious === base.href &&
            page.state.accountSettingsBase === base.href &&
            backThroughWorkspaceEntries(
              fromPhoneCode ? [page.url.href, base.href] : [base.href],
            )
          )
            return;
        }
        const parent = accountParent;
        if (
          page.state.accountSettingsPrevious === parent.href &&
          backThroughWorkspaceEntries(
            fromPhoneCode ? [page.url.href, parent.href] : [parent.href],
          )
        )
          return;
        void goto(parent, {
          replace: true,
          reset: false,
          state: {
            ...page.state,
            accountPhoneCode: undefined,
            accountSettingsPrevious: page.state.accountSettingsBase,
          },
        });
      }}
      oncloseAccountLocation={() => {
        const parent = accountSettingsUrl({ url: page.url, open: false });
        const previous = page.state.accountSettingsPrevious;
        const path: [string, ...string[]] = [parent.href];
        if (previous === accountParent.href) path.unshift(previous);
        if (page.state.accountPhoneCode) path.unshift(page.url.href);
        if (
          page.state.accountSettingsBase === parent.href &&
          (previous === parent.href || previous === accountParent.href) &&
          backThroughWorkspaceEntries(path)
        )
          return;
        void goto(parent, {
          replace: true,
          reset: false,
          state: {
            ...page.state,
            accountPhoneCode: undefined,
            accountSettingsPrevious: undefined,
            accountSettingsBase: undefined,
          },
        });
      }}
      locale={getDisplayLocale()}
      onLocaleChange={changeDisplayLocale}
    >
      {#snippet children(
        onsettings: AppShellProps["onsettings"],
        rememberSettingsOpener: (opener: HTMLElement) => void,
      )}
        <AppShell
          {...auth}
          account={auth.account ?? auth.guest}
          accountActions={auth.accountActions && {
            ...auth.accountActions,
            rememberSettingsOpener,
          }}
          {onsettings}
          {navigation}
          {dir}
          {active}
          projects={sidebarProjects}
          {participant}
          {back}
          {compactPage}
          {scroll}
          bind:contentRef
          headerCenter={isManagedConversation
            ? toolbar.activityTabs
            : undefined}
          headerStart={signedInUserId && isProjectDetail && !isEmailUpdates
            ? managementHeader
            : undefined}
          header={participant
            ? participantActions
            : activitySettings || showActivityActions
              ? activityToolbar
              : toolbar.actions}
          oncreateproject={signedInUserId ||
          (projectManagement.login && !projectManagement.sessionRecovery)
            ? openCreation
            : undefined}
        >
          {@render pageContent()}
        </AppShell>
        <ActivityPreviewDialog
          bind:open={
            () => preview.open,
            (next) => {
              if (!next) preview.close();
            }
          }
          opener={previewButton ?? null}
          getInput={() => preview.source?.getInput()}
          connectAnalysis={preview.source?.connectAnalysis}
          preparation={preview.open
            ? preview.source?.getPreparation?.()
            : undefined}
          retryRefresh={preview.open
            ? preview.source?.getRetryRefresh?.()
            : undefined}
          {dir}
        />
        {#if preview.publishedReview && page.params.conversationSlugId}
          <PublishedActivityReview
            conversationSlugId={page.params.conversationSlugId}
          />
        {:else}
          <EditorDecisionDialog
            mode={currentDiscard && activityDirty
              ? isManagedConversation
                ? "published-discard"
                : "discard"
              : undefined}
            discardDescription={currentDiscard && !currentDiscard.resume
              ? m.mapping_draft_use_saved()
              : undefined}
            {dir}
            oncancel={() => (discardDecision = undefined)}
            onresolve={discardActivityChanges}
          />
        {/if}
      {/snippet}
    </WorkspaceSettings>
  </div>
</div>
