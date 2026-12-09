<script lang="ts">
  import { replaceEqualDeep } from "@tanstack/svelte-query";
  import { getAbortSignal, onMount, type Snippet, tick } from "svelte";
  import { createSubscriber, SvelteURL } from "svelte/reactivity";

  import {
    manualSetup,
    resolveLinkedSetup,
  } from "#lib/api/agora/compose-setup.js";
  import {
    type ConversationSetup,
    hasSwitchableClosedResult,
    normalizePublishedEdit,
  } from "#lib/api/agora/conversation-setup.js";
  import { createProjectsRuntime } from "#lib/api/agora/create-projects-api.js";
  import {
    draftAuthoringInputs,
    editorContent,
    editorSettingsFromConversation,
  } from "#lib/api/agora/draft-authoring.js";
  import { participantProject } from "#lib/api/agora/participant-project.js";
  import type {
    ConversationDraftSetupChange,
    ProjectSettingsTarget,
  } from "#lib/api/agora/projects.js";
  import settingsIcon from "#lib/assets/agora/project-detail/settings.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, localizeHref } from "#lib/paraglide/runtime.js";
  import {
    afterNavigate,
    beforeNavigate,
    goto,
    type GotoOptions,
    snapshot,
  } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import {
    type ActivityEdit,
    activityEditSummary,
  } from "$components/agora/activity-edit-summary.js";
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
    type ConversationEditorSettings,
    submittedEditorSettingsSchema,
  } from "$logic/agora/conversation-settings.js";
  import {
    eligibleLinkedSources,
    isLinkedSourceReady,
    mappingGenerationStatus,
  } from "$logic/agora/linked-conversation.js";
  import {
    exploreHref,
    exploreOriginHref,
    historyHref,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import { rankingSourceChoices } from "$logic/agora/plural-voting.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { provideEditorNavigation } from "$state/agora/editor-navigation.js";
  import { createEmailUpdateHistory } from "$state/agora/email-update-history.js";
  import { discardLegacyGatheringResponses } from "$state/agora/local-participant-gathering.js";
  import { getNotifications } from "$state/agora/notifications.svelte.js";
  import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
  import { createParticipationHistory } from "$state/agora/participation-history.svelte.js";
  import {
    createParticipantSession,
    createWorkspaceProjects,
    type ParticipantOwner,
    setWorkspaceProjects,
  } from "$state/agora/workspace-projects.svelte.js";
  import AppShell from "$ui/agora/app-shell.svelte";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import { conversationKinds } from "$ui/agora/conversation-kinds.js";
  import ConversationWorkspace from "$ui/agora/conversation-workspace.svelte";
  import NavigationIcon from "$ui/agora/navigation-icon.svelte";
  import type {
    AppShellProps,
    WorkspaceNavigationItem,
  } from "$ui/agora/view-types.js";
  import WorkspaceSwitcher from "$ui/agora/workspace-switcher.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import {
    getDuplicateSeedOpinionIndexes,
    MAX_SEED_OPINIONS_PER_SUBMISSION,
  } from "../../../../../shared/src/seedOpinions.js";
  import ActivityChangeReview from "./activity-change-review.svelte";
  import {
    type ActivityChangeReviewHandle,
    changedPluralVotingMappings,
    participationRankingConfig,
  } from "./close-activity-selection.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import ConversationPublicationControls from "./conversation-publication-controls.svelte";
  import {
    type ConversationSettingsTarget,
    setConversationSettings,
    type WorkspaceTab,
  } from "./conversation-settings.js";
  import ConversationSettingsDialog from "./conversation-settings-dialog.svelte";
  import { createPublishedSetupEdits } from "./conversation-setup-edits.svelte.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import { emailUpdateActivityFromConversation } from "./email-update-activity.js";
  import {
    emailUpdateBackLink,
    emailUpdateBookmarkUrl,
    emailUpdateHref,
    emailUpdatePushState,
    emailUpdateReplaceOptions,
    isPreviousEmailUpdatePage,
    readEmailUpdateRoute,
  } from "./email-update-navigation.js";
  import { exploreEntryState } from "./explore-entry.js";
  import { provideExploreQueries } from "./explore-queries.js";
  import { membershipHref, organizationsHref } from "./organization-links.js";
  import {
    isOrganizationRoute,
    isSameTabClick,
    organizationBackLink,
    organizationParentLink,
    privateOrganizationEntry,
  } from "./organization-navigation.js";
  import { participantProjectContent } from "./participant-project-presentation.js";
  import ProjectCreateDialog from "./project-create-dialog.svelte";
  import ProjectSettingsDialog from "./project-settings-dialog.svelte";
  import ProjectShareControl from "./project-share-control.svelte";
  import {
    pinnedQuestion,
    surveyQuestionBookmark,
  } from "./ranking-source-navigation.js";
  import { createSampleOpinionReview } from "./sample-moderation-opinions.js";
  import type {
    OpenEmailUpdates,
    WorkspaceSessionControls,
  } from "./view-types.js";
  import {
    backThroughWorkspaceEntries,
    previousWorkspaceEntryMatches,
  } from "./workspace-history.js";
  import { provideWorkspaceTitleObserver } from "./workspace-page-header.js";
  import WorkspaceSettings from "./workspace-settings.svelte";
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
  const readInbox = getNotifications();
  const inbox = $derived(readInbox());
  const readOrganizations = getOrganizationWorkspace();
  provideExploreQueries();
  const workspace = createWorkspaceProjects({
    viewingDirectory: () => isExplore || !!page.state.exploreOrigin,
    loadRuntime: async () => {
      const url = page.url;
      const runtime = await createProjectsRuntime({
        readOrganizations,
        participantSlug: participant ? page.params.projectSlug : undefined,
      });
      if (
        runtime?.participantPreview?.importedHash === url.hash &&
        page.url.href === url.href
      ) {
        const clean = new SvelteURL(url.href);
        clean.hash = "";
        await goto(clean, { state: page.state, shallow: true, replace: true });
      }
      return runtime;
    },
  });
  let participantSession = $derived(createParticipantSession(participantOwner));
  const emailUpdateHistory = $derived(
    createEmailUpdateHistory(participantSession.owner.userId),
  );
  const historyStore = createParticipationHistory({
    account: () => {
      if (!participantOwner) return undefined;
      if (participantOwner.userId === undefined)
        return participantOwner.accountStatus;
      return {
        kind: participantOwner.accountStatus,
        userId: participantOwner.userId,
      };
    },
    historyExamples: () => workspace.historyExamples,
  });
  const participantView = $derived({
    session: participantSession,
    history: historyStore.current,
  });
  let createOpen = $state(false);
  let settingsTarget = $state.raw<ProjectSettingsTarget | undefined>();
  let shareOpen = $state(false);
  let editorNavigationFailed = $state(false);
  let navigationFailedProject = $state<WorkspaceProject | undefined>();
  let contentRef = $state.raw<HTMLElement | null>(null);
  let compactPage = $state.raw<AppShellProps["compactPage"]>();
  const observeTitle = provideWorkspaceTitleObserver({
    getPane: () => contentRef,
    onChange: (page) => {
      compactPage = page;
    },
  });
  let tabsRef = $state.raw<HTMLElement | null>(null);
  let projectSettingsButton = $state.raw<HTMLElement | null>(null);
  let pendingScroll: number | undefined;

  function openCreateProject(): void {
    if (
      workspace.hasMockControls &&
      !auth.account &&
      auth.onlogin &&
      document.activeElement instanceof HTMLElement
    ) {
      auth.onlogin({ opener: document.activeElement });
      return;
    }
    createOpen = true;
  }

  function openProjectSettings(target: ProjectSettingsTarget): void {
    settingsTarget = target;
  }

  snapshot({
    id: "workspace-content-scroll",
    capture: () => contentRef?.scrollTop ?? 0,
    restore: (top: number) => {
      // Initial restoration can precede browser-local project loading.
      if (contentRef && workspace.status.kind === "ready") {
        contentRef.scrollTop = top;
        pendingScroll = undefined;
      } else {
        pendingScroll = top;
      }
    },
    reset: () => {
      // A new shallow entry (such as the survey sheet) has no snapshot yet,
      // but still displays the current page in the same scroll pane.
      if (page.shallow) return;
      pendingScroll = undefined;
      if (contentRef)
        contentRef.scrollTop =
          page.state.exploreShelf?.top ?? page.state.exploreLandingTop ?? 0;
    },
  });
  setWorkspaceProjects({
    projects: workspace,
    get emailUpdateHistory() {
      return emailUpdateHistory;
    },
    get participationHistory() {
      return historyStore.current;
    },
    get participantSession() {
      return participantSession;
    },
    getOpinionReportTarget(input) {
      if (workspace.status.kind !== "ready") return undefined;
      const target = workspace.status.api.getOpinionReportTarget?.(input);
      return target?.kind === "api" && !signedInUserId ? undefined : target;
    },
    openCreateProject,
    openProjectSettings,
  });
  $effect(() => {
    const element = contentRef;
    if (
      workspace.status.kind === "ready" &&
      element &&
      pendingScroll !== undefined
    ) {
      element.scrollTop = pendingScroll;
      pendingScroll = undefined;
    }
  });
  onMount(() => {
    discardLegacyGatheringResponses();
    void workspace.initialize();
  });
  const isExplore = $derived(
    page.route.id?.startsWith("/(agora)/explore") === true,
  );
  const exploreOrigin = $derived(page.state.exploreOrigin);
  const participant = $derived(
    page.route.id?.startsWith("/(agora)/participate/") === true,
  );
  const participantFromHistory = $derived(
    participant &&
      (page.url.searchParams.get("from") === "history" ||
        page.url.searchParams.get("from") === "history-project"),
  );
  const active = $derived<AppShellProps["active"]>(
    isOrganizationRoute(page.route.id)
      ? "organizations"
      : page.route.id === "/(agora)/notifications"
        ? "notifications"
        : page.route.id === "/(agora)/history" ||
            (participant && (!exploreOrigin || participantFromHistory))
          ? "history"
          : isExplore || participant
            ? "explore"
            : page.params.projectSlug
              ? { projectSlug: page.params.projectSlug }
              : page.route.id?.includes("/projects")
                ? "projects"
                : "home",
  );
  const projects = $derived(
    workspace.projects.map((project) => ({
      projectSlug: project.projectSlug,
      value: project.projectSlug,
      label: project.projectTitle,
      href: localizeHref(
        resolve("/(agora)/project/[projectSlug]", {
          projectSlug: project.projectSlug,
        }),
      ),
    })),
  );
  const currentProjectLink = $derived(
    projects.find(({ projectSlug }) => projectSlug === page.params.projectSlug),
  );
  const isProjectDetail = $derived(
    !participant && page.params.projectSlug !== undefined,
  );
  const isProjectDraft = $derived(
    page.route.id === "/(agora)/project/[projectSlug]/draft/[draftId]",
  );
  const isEmailUpdates = $derived(
    page.route.id === "/(agora)/project/[projectSlug]/email-updates/[[view]]",
  );
  const projectsHref = $derived(localizeHref(resolve("/(agora)/projects")));
  const parentProjectHref = $derived(
    isProjectDraft && page.params.projectSlug !== undefined
      ? localizeHref(
          resolve("/(agora)/project/[projectSlug]", {
            projectSlug: page.params.projectSlug,
          }),
        )
      : undefined,
  );
  const currentProject = $derived(
    workspace.projects.find(
      (project) => project.projectSlug === page.params.projectSlug,
    ),
  );
  const back = $derived.by(() => {
    const previous = page.state.activityAnalysisPrevious;
    if (
      previous?.startsWith("/") &&
      !previous.startsWith("//") &&
      (participant || isProjectDetail)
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
          else void goto(href, { replace: true });
        },
      };
    }
    if (isOrganizationRoute(page.route.id)) {
      const { organizationSlug } = page.params;
      const isSection =
        page.route.id === "/(agora)/organizations/[organizationSlug]/members" ||
        page.route.id === "/(agora)/organizations/[organizationSlug]/profile";
      const root = page.route.id === "/(agora)/organizations";
      const parent = organizationParentLink({
        origin: page.state.organizationOrigin,
        replace: (href) => goto(href, { replace: true }),
        href:
          isSection && organizationSlug
            ? membershipHref(organizationSlug)
            : root
              ? localizeHref(resolve("/(agora)/home"))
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
          const entry = page.url.href;
          const account = readOrganizations();
          void continueAfterEditor({
            target: {
              kind: "organization-back",
              follow: parent.follow,
              isCurrent: () =>
                entry === page.url.href && account === readOrganizations(),
            },
            leavesSetup: false,
          });
        },
      };
    }
    if (isExplore && page.route.id !== "/(agora)/explore") {
      if (page.params.organizationSlug) {
        const origin = organizationBackLink({
          origin: page.state.organizationOrigin,
          replace: (href) => goto(href, { replace: true }),
        });
        if (origin) return origin;
      }
      return {
        href: exploreHref(),
        destination: m.app_nav_explore(),
        label: m.app_nav_explore(),
      };
    }
    if (participant) {
      const { projectSlug, conversationId } = page.params;
      const activitiesTab = page.url.searchParams.get("tab") === "activities";
      if (page.url.searchParams.get("from") === "history") {
        return {
          href:
            historyHref() +
            (conversationId || activitiesTab ? "" : "?tab=projects"),
          destination: m.app_nav_history(),
          label: m.app_nav_history(),
        };
      }
      if (projectSlug && conversationId) {
        const parent = workspace.getParticipantProject(projectSlug);
        if (parent || workspace.status.kind !== "ready") {
          const title = parent && participantProjectContent(parent).title;
          const backToProject = m.app_nav_back_project();
          return {
            href:
              participantProjectHref(projectSlug) +
              (participantFromHistory
                ? activitiesTab
                  ? "?from=history&tab=activities"
                  : "?from=history"
                : ""),
            destination: title ?? backToProject,
            label: title ? `${backToProject} ${title}` : backToProject,
          };
        }
      }
      return {
        href: exploreOrigin ? exploreOriginHref(exploreOrigin) : historyHref(),
        destination: exploreOrigin ? m.app_nav_explore() : m.app_nav_history(),
        label: exploreOrigin ? m.app_nav_explore() : m.app_nav_history(),
      };
    }
    if (!isProjectDetail) return undefined;
    if (isEmailUpdates && currentProject && workspace.status.kind === "ready") {
      const { projectSlug } = currentProject;
      const sourceId = page.url.searchParams.get("activity");
      const source =
        sourceId &&
        workspace
          .getCreatedConversations(projectSlug)
          .find(({ id }) => id === sourceId);
      return {
        ...emailUpdateBackLink({
          route: readEmailUpdateRoute({
            projectSlug,
            searchParams: page.url.searchParams,
            activities: source
              ? [emailUpdateActivityFromConversation(source)]
              : [],
            view: page.params.view,
          }),
          view: page.params.view,
          projectTitle: currentProject.projectTitle,
        }),
        onclick: followEmailUpdateBack,
      };
    }
    if (parentProjectHref) {
      const title = currentProject?.projectTitle;
      const backToProject = m.project_draft_back_to_project();
      return {
        href: parentProjectHref,
        destination: title ?? backToProject,
        label: title ? `${backToProject} ${title}` : backToProject,
      };
    }
    return {
      href: projectsHref,
      destination: m.app_nav_projects(),
      label: m.project_create_back(),
      onclick: isEmailUpdates ? followEmailUpdateBack : undefined,
    };
  });
  const projectDrafts = $derived(
    isProjectDraft && currentProject && workspace.status.kind === "ready"
      ? workspace.getConversationDrafts(currentProject.projectSlug)
      : [],
  );
  const currentDraft = $derived(
    projectDrafts.find((draft) => draft.id === page.params.draftId),
  );
  const projectConversations = $derived(
    isProjectDraft && currentProject
      ? workspace.getCreatedConversations(currentProject.projectSlug)
      : [],
  );
  const createdActivity = $derived(
    projectConversations.find((c) => c.id === page.params.draftId),
  );
  const projectSources = $derived(
    isProjectDraft && currentProject
      ? workspace.getLinkedConversationSources(currentProject.projectSlug)
      : [],
  );
  const conversationLinks = $derived.by(() => {
    const projectSlug = currentProject?.projectSlug;
    if (!projectSlug) return [];
    return projectSources.map(
      ({ id, conversationType: kind, title, prioritizationMethod }) => ({
        value: id,
        label: title,
        kind,
        method: prioritizationMethod,
        description: conversationKinds[kind].label(),
        href: localizeHref(
          resolve("/(agora)/project/[projectSlug]/draft/[draftId]", {
            projectSlug,
            draftId: id,
          }),
        ),
      }),
    );
  });
  const currentConversationLink = $derived(
    conversationLinks.find(({ value }) => value === page.params.draftId),
  );
  const activityIdentity = $derived(currentDraft ?? createdActivity);
  const kind = $derived(
    currentDraft?.conversationType ?? createdActivity?.setup.conversationType,
  );
  function workspaceTab(tab: string | null): WorkspaceTab {
    return tab === "moderation" || tab === "analysis" ? tab : "setup";
  }
  let selectedTab = $derived(workspaceTab(page.url.searchParams.get("tab")));
  const tabs = $derived(
    !activityIdentity
      ? []
      : ([
          { value: "setup", label: m.draft_preview_setup() },
          { value: "moderation", label: m.opinion_feed_title() },
          { value: "analysis", label: m.draft_preview_analysis() },
        ] as const),
  );
  const editorId = $derived(activityIdentity?.id);
  // The editor belongs to this visit, not the stored record's revision. Its
  // lifetime also ends when the protected account's layout unmounts.
  const editor = $derived(
    editorId
      ? {
          edits: createPublishedSetupEdits(),
          lifetime: getAbortSignal(),
        }
      : undefined,
  );
  // Only the visible example reads this derived. Its history spans tab and
  // policy changes, but never a different activity visit or signed-in account.
  const sampleReviewScope = $derived({ editorId, signedInUserId, kind });
  const sampleOpinionReview = $derived(
    createSampleOpinionReview({
      prioritizing: sampleReviewScope.kind === "prioritizing",
    }),
  );
  const draftInputs = $derived(
    currentDraft ? draftAuthoringInputs(currentDraft) : undefined,
  );
  const savedContent = $derived(
    createdActivity
      ? editorContent({
          source: createdActivity.setup,
          seedIds: createdActivity.seedIds,
        })
      : draftInputs?.content,
  );
  const savedSettings = $derived(
    createdActivity
      ? editorSettingsFromConversation(createdActivity)
      : draftInputs?.settings,
  );
  const pendingWrite = $derived(
    workspace.isPublishingConversationDraft ||
      workspace.isSavingConversationDraftSettings ||
      workspace.isUpdatingCreatedConversation,
  );
  const linkedSources = $derived(
    currentDraft
      ? eligibleLinkedSources({
          sources: projectSources,
          targetId: currentDraft.id,
          targetType: currentDraft.conversationType,
        })
      : createdActivity?.linkedSourceAtPublish
        ? [createdActivity.linkedSourceAtPublish]
        : [],
  );
  const linkedSource = $derived(
    savedSettings?.linkedConversation
      ? linkedSources.find(
          (source) => source.id === savedSettings.linkedConversation?.sourceId,
        )
      : undefined,
  );
  const mappingDraft = $derived(
    currentDraft?.conversationType === "polis" &&
      savedSettings?.linkedConversation &&
      linkedSource?.conversationType === "gathering"
      ? {
          link: savedSettings.linkedConversation,
          source: linkedSource,
        }
      : undefined,
  );
  const mappingDeadline = $derived(
    mappingDraft?.link.mappingGeneration?.readyAt,
  );
  const watchDeadline = $derived.by(() => {
    const deadline = mappingDeadline;
    if (deadline === undefined) return undefined;
    return createSubscriber((update) => {
      if (deadline <= Date.now()) return;
      const schedule = (remaining: number): number =>
        window.setTimeout(
          () => {
            // A clock adjustment can move a persisted deadline back into the future.
            const next = deadline - Date.now();
            if (next > 0) timer = schedule(next);
            else update();
          },
          Math.min(remaining, 2_147_483_647),
        );
      let timer = schedule(deadline - Date.now());
      return () => {
        window.clearTimeout(timer);
      };
    });
  });
  const generationStatus = $derived.by(() => {
    if (!mappingDraft) return "ready";
    watchDeadline?.();
    const { link, source } = mappingDraft;
    return mappingGenerationStatus({ link, source, now: Date.now() });
  });
  const waitingForMapping = $derived(generationStatus !== "ready");
  const createBlockedReason = $derived.by(() => {
    if (!currentDraft || !savedSettings) return undefined;
    if (!savedSettings.linkedConversation) {
      return savedSettings.participation.kind === "gathering" &&
        savedSettings.participation.gatheringMode === "amend"
        ? m.linked_picker_choose()
        : undefined;
    }
    if (!linkedSource) return m.linked_create_unavailable();
    if (!isLinkedSourceReady(linkedSource))
      return m.linked_open_source_not_ready({ title: linkedSource.title });
    if (generationStatus === "unprepared") return m.linked_mapping_generate();
    if (waitingForMapping) return m.linked_mapping_generation_preparing();
    const composed = linkedPreview?.setup;
    if (composed?.conversationType === "polis") {
      if (composed.seedOpinions.length > MAX_SEED_OPINIONS_PER_SUBMISSION)
        return m.authoring_check_content();
      if (
        getDuplicateSeedOpinionIndexes({
          opinions: composed.seedOpinions.map((plainText, index) => ({
            index,
            plainText,
          })),
          existingOpinions: [],
        }).length
      )
        return m.activity_duplicate_seed();
    }
    return undefined;
  });
  const blockedReasonId = $props.id();
  const authoredSetup = $derived(
    currentDraft && savedSettings && savedContent
      ? manualSetup({ settings: savedSettings, content: savedContent })
      : undefined,
  );
  const linkedPreview = $derived(
    authoredSetup &&
      savedSettings?.linkedConversation &&
      linkedSource &&
      !waitingForMapping
      ? resolveLinkedSetup({
          setup: authoredSetup,
          source: linkedSource,
          link: savedSettings.linkedConversation,
        })
      : undefined,
  );
  const publicationSetup = $derived(
    savedSettings?.linkedConversation ? linkedPreview?.setup : authoredSetup,
  );
  const editingSetup = $derived(!!createdActivity && selectedTab === "setup");
  const draftSettings = $derived(
    savedSettings && editingSetup && editor?.edits.participation
      ? { ...savedSettings, participation: editor.edits.participation }
      : savedSettings,
  );
  const content = $derived(
    (editingSetup ? editor?.edits.content : undefined) ?? savedContent,
  );
  // Keep the editor's lifetime connected on every tab, not just while Setup is mounted.
  const dirty = $derived(editor?.edits.dirty === true && editingSetup);
  function seedIds({
    setup,
    content,
  }: {
    setup: ConversationSetup;
    content: AuthoringContent;
  }): string[] {
    const rows =
      setup.conversationType === "gathering"
        ? content.responses
        : content.statements;
    return rows.map(({ id }) => id);
  }
  let saveReview = $state.raw<ActivityChangeReviewHandle>();
  function reviewActivityEdit(change: ActivityEdit) {
    const sources = changedPluralVotingMappings({
      linkedSourceId: change.next.linkedConversation?.sourceId,
      previous: participationRankingConfig(change.previous.participation),
      next: participationRankingConfig(change.next.participation),
      sources: projectSources,
    });
    const rows = activityEditSummary({
      ...change,
      sourceChoices: rankingSourceChoices({
        projectSurvey: currentProject?.survey,
        activitySurvey: change.next.settings?.activitySurvey,
        projectSources,
        linkedSourceId: change.next.linkedConversation?.sourceId,
      }),
    });
    // Both callers already excluded unchanged payloads. A missing summary
    // cannot authorize that write, even if it includes optional closures.
    if (!rows.length) return false;
    return saveReview?.choose({ rows, sources });
  }
  async function saveChanges(): Promise<boolean | undefined> {
    const active = editor;
    const conversation = createdActivity;
    if (
      !active ||
      !conversation ||
      !dirty ||
      !draftSettings ||
      !content ||
      !savedSettings ||
      !savedContent ||
      pendingWrite
    )
      return false;
    const proposed = $state.snapshot({ settings: draftSettings, content });
    const setup = manualSetup(proposed);
    if (!setup) {
      active.edits.reportFailure();
      return false;
    }
    const stagedParticipation = active.edits.participation;
    const stagedContent = active.edits.content;
    const stillCurrent = () =>
      !active.lifetime.aborted &&
      stagedParticipation === active.edits.participation &&
      stagedContent === active.edits.content;
    try {
      const submitted = {
        setup: normalizePublishedEdit({
          previous: conversation.setup,
          next: setup,
        }),
        seedIds: seedIds({ setup, content: proposed.content }),
      };
      const previousIds = seedIds({
        setup: conversation.setup,
        content: savedContent,
      });
      if (
        replaceEqualDeep(conversation.setup, submitted.setup) ===
          conversation.setup &&
        replaceEqualDeep(previousIds, submitted.seedIds) === previousIds
      ) {
        active.edits.discard();
        return true;
      }
      const closeMappingIds = await reviewActivityEdit({
        previous: savedSettings,
        next: editorSettingsFromConversation({ ...conversation, ...submitted }),
        previousContent: savedContent,
        nextContent: editorContent({
          source: submitted.setup,
          seedIds: submitted.seedIds,
        }),
      });
      if (!stillCurrent() || closeMappingIds === undefined) return undefined;
      if (closeMappingIds === false) {
        active.edits.reportFailure();
        return false;
      }
      const updated = await workspace.updateCreatedConversation({
        projectSlug: conversation.projectSlug,
        conversationId: conversation.id,
        expectedRevision: conversation.revision,
        change: { kind: "setup", closeMappingIds, ...submitted },
      });
      if (!updated) {
        if (stillCurrent()) active.edits.reportFailure();
        return false;
      }
      if (!stillCurrent()) return undefined;
      active.edits.discard();
      return true;
    } catch {
      if (stillCurrent()) active.edits.reportFailure();
      return false;
    }
  }
  async function saveDialogSettings(
    proposed: ConversationEditorSettings,
  ): Promise<boolean | undefined> {
    const active = editor;
    if (!active || !savedSettings || pendingWrite) return false;
    const parsed = submittedEditorSettingsSchema.safeParse(proposed);
    if (!parsed.success) return false;
    const editorSettings = parsed.data;
    const previous = $state.snapshot(savedSettings);
    // The form always supplies a settings object, including when all overrides
    // are inherited. Compare that same representation before creating a write.
    previous.settings ??= {};
    if (replaceEqualDeep(previous, editorSettings) === previous) return true;
    const conversation = createdActivity;
    const draft = currentDraft;
    const closeMappingIds = await reviewActivityEdit({
      previous,
      next: editorSettings,
    });
    const currentVisit = () => !active.lifetime.aborted;
    if (!currentVisit() || closeMappingIds === undefined) return undefined;
    if (closeMappingIds === false) return false;
    if (draft !== currentDraft || conversation !== createdActivity)
      return false;
    try {
      if (draft) {
        const saved = await workspace.saveConversationDraftSettings({
          projectSlug: draft.projectSlug,
          draftId: draft.id,
          editorSettings,
          closeMappingIds,
        });
        return !!saved && currentVisit();
      }
      if (!conversation) return false;
      const updated = await workspace.updateCreatedConversation({
        projectSlug: conversation.projectSlug,
        conversationId: conversation.id,
        expectedRevision: conversation.revision,
        change: { kind: "settings", editorSettings, closeMappingIds },
      });
      if (!updated || !currentVisit()) return false;
      // Drop staged changes satisfied by the dialog without publishing the rest.
      active.edits.settingsSaved({
        previous: previous.participation,
        confirmed: editorSettingsFromConversation(updated).participation,
      });
      return true;
    } catch {
      return false;
    }
  }
  async function changeStatus({
    status,
    closeMappingIds,
  }: {
    status: "open" | "closed";
    closeMappingIds?: string[];
  }): Promise<boolean> {
    if (!createdActivity || pendingWrite) return false;
    try {
      return (
        (await workspace.updateCreatedConversation({
          projectSlug: createdActivity.projectSlug,
          conversationId: createdActivity.id,
          expectedRevision: createdActivity.revision,
          change: { kind: "status", status, closeMappingIds },
        })) !== undefined
      );
    } catch {
      return false;
    }
  }
  let editTarget = $state.raw<ConversationSettingsTarget>();
  const emailUpdateScope = $derived.by(() => {
    if (!workspace.hasMockControls || !currentProject) return undefined;
    const { projectSlug } = currentProject;
    if (createdActivity)
      return { projectSlug, activityId: createdActivity.id, tab: selectedTab };
    if (page.route.id === "/(agora)/project/[projectSlug]")
      return { projectSlug };
    return undefined;
  });
  const activeSettings = $derived(
    page.route.id === "/(agora)/project/[projectSlug]" &&
      settingsTarget !== undefined &&
      (settingsTarget.section !== "email-updates" || emailUpdateScope) &&
      currentProject?.projectSlug === settingsTarget.projectSlug
      ? settingsTarget
      : undefined,
  );
  const settingsOpen = $derived(activeSettings !== undefined);
  const activeEditTarget = $derived(
    (editTarget?.field === "email-updates" && !emailUpdateScope) ||
      (editTarget?.field === "survey" &&
        (!workspace.hasMockControls ||
          !createdActivity ||
          !pinnedQuestion({
            survey: createdActivity.settings?.activitySurvey,
            pin: editTarget.pin,
          })))
      ? undefined
      : editTarget,
  );
  function editDraft(target: ConversationSettingsTarget) {
    if (activityIdentity && draftSettings && !pendingWrite) editTarget = target;
  }
  function persistDraftSetup(
    change: ConversationDraftSetupChange,
    closeMappingIds?: string[],
  ) {
    if (!currentDraft || pendingWrite) return false;
    return workspace.saveConversationDraftSetup({
      projectSlug: currentDraft.projectSlug,
      draftId: currentDraft.id,
      change,
      closeMappingIds,
    });
  }
  setConversationSettings({
    get mappingGenerationStatus() {
      return generationStatus;
    },
    get dirty() {
      return dirty;
    },
    getSampleOpinionReview: () => sampleOpinionReview,
    get tab() {
      return selectedTab;
    },
    get applied() {
      return draftSettings;
    },
    edit: editDraft,
    get content() {
      return content;
    },
    get projectSources() {
      return projectSources;
    },
    get linkedSources() {
      return linkedSources;
    },
    replaceContent(next) {
      if (currentDraft)
        return persistDraftSetup({ kind: "content", authoringContent: next });
      if (!editingSetup || !editor || !savedContent || pendingWrite)
        return false;
      editor.edits.stageContent({ saved: savedContent, next });
      return true;
    },
    setParticipation(participation, closeMappingIds?: string[]) {
      if (currentDraft)
        return persistDraftSetup(
          { kind: "participation", participation },
          closeMappingIds,
        );
      if (!editingSetup || !editor || !savedSettings || pendingWrite)
        return false;
      editor.edits.stageParticipation({
        saved: savedSettings.participation,
        next: participation,
      });
      return true;
    },
    setLinkedConversation({ link, participation }) {
      return persistDraftSetup({
        kind: "link",
        linkedConversation: link,
        participation,
      });
    },
  });
  async function publish({
    closeSourceOnPublish,
    closeMappingIds,
  }: {
    closeSourceOnPublish: boolean;
    closeMappingIds: string[];
  }): Promise<boolean> {
    const active = editor;
    const draft = currentDraft;
    const submittedContent = savedContent;
    const preview = publicationSetup;
    if (
      !active ||
      !draft ||
      !savedSettings ||
      !authoredSetup ||
      !preview ||
      !submittedContent ||
      pendingWrite ||
      createBlockedReason
    )
      return false;
    // Send only the facilitator's own seeds. The write resolves the linked
    // contributions against its current source, not this screen's preview.
    const setup = { ...authoredSetup };
    if (
      setup.conversationType === "gathering" &&
      preview.conversationType === "gathering"
    ) {
      setup.responseVisibility = preview.responseVisibility;
      setup.responseFormat = preview.responseFormat;
    } else if (
      setup.conversationType === "prioritizing" &&
      setup.prioritizationType === "comparisons" &&
      preview.conversationType === "prioritizing" &&
      preview.prioritizationType === "comparisons"
    ) {
      setup.allowParticipantStatements = preview.allowParticipantStatements;
    }
    const created = await workspace.publishConversationDraft({
      projectSlug: draft.projectSlug,
      draftId: draft.id,
      setup,
      closeMappingIds,
      linkedConversation: savedSettings.linkedConversation
        ? { ...savedSettings.linkedConversation, closeSourceOnPublish }
        : null,
      manualSeedIds: seedIds({ setup, content: submittedContent }),
    });
    return !!created && !active.lifetime.aborted;
  }
  function editName(event: MouseEvent) {
    editDraft({
      field: "name",
      opener:
        event.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : undefined,
    });
  }

  type EditDestination =
    | { kind: "discard" }
    | { kind: "tab"; tab: WorkspaceTab }
    | {
        kind: "email-updates";
        href: string;
        origin: URL;
        isCurrent: () => boolean;
      }
    | { kind: "email-update-back"; href: string; isCurrent: () => boolean }
    | {
        kind: "organization-back";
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
  let decision = $state.raw<{
    target: EditDestination;
    status: "idle" | "pending" | "failed";
  }>();
  let restoreTabFocus = false;
  function focusSelectedTab() {
    const tab = tabsRef?.querySelector('[role="tab"][aria-selected="true"]');
    if (tab instanceof HTMLElement) tab.focus({ preventScroll: true });
  }
  async function saveFromHeader(event: MouseEvent) {
    const active = editor;
    const hadFocus = document.activeElement === event.currentTarget;
    if ((await saveChanges()) && hadFocus) {
      await tick();
      if (
        active &&
        !active.lifetime.aborted &&
        document.activeElement === document.body
      )
        focusSelectedTab();
    }
  }
  function ask(target: EditDestination) {
    if (decision) return;
    restoreTabFocus = target.kind === "tab";
    decision = { target, status: "idle" };
  }
  async function openTab(tab: WorkspaceTab) {
    // Keep tab changes local unless a link selected a tab.
    if (!page.url.searchParams.has("tab")) {
      selectedTab = tab;
      return;
    }
    const url = new URL(page.url.href);
    if (tab === "setup") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    await goto(url, { replace: true, reset: false });
  }
  function chooseTab(tab: WorkspaceTab) {
    if (tab === selectedTab) return;
    if (dirty) {
      if (!pendingWrite) ask({ kind: "tab", tab });
    } else void openTab(tab);
  }
  async function resolveDecision(action: "save" | "discard") {
    const target = decision?.target;
    const active = editor;
    if (!target || !active || decision?.status === "pending" || pendingWrite)
      return;
    if ("isCurrent" in target && !target.isCurrent()) {
      decision = undefined;
      return;
    }
    decision = { target, status: "pending" };
    // A navigation, or unmounting the account-bound layout, can retire this
    // decision during either await.
    const isCurrent = () =>
      !active.lifetime.aborted && decision?.target === target;
    try {
      if (action === "save" && dirty) {
        const saved = await saveChanges();
        if (!saved) {
          if (isCurrent())
            decision =
              saved === undefined ? undefined : { target, status: "failed" };
          return;
        }
      }
      if (!isCurrent()) return;
      if (action === "discard") active.edits.discard();
      if (target.kind === "tab") await openTab(target.tab);
      else if (target.kind === "discard") restoreTabFocus = true;
      else await followDestination(target);
      if (isCurrent()) decision = undefined;
    } catch {
      if (isCurrent()) decision = { target, status: "failed" };
    }
  }
  type NavigationDestination = Exclude<
    EditDestination,
    { kind: "tab" | "discard" }
  >;
  // These same-page replacements bookmark the return tab and optional settings
  // dialog. They are not a request to close another editor or reopen a dialog.
  let emailUpdateBookmark: { url: URL; done: Promise<void> } | undefined;
  let returningToEmailSettings: { from: string; pathname: string } | undefined;
  async function replaceEmailUpdateBookmark(url: URL) {
    const bookmark = {
      url,
      done: goto(url, { replace: true, reset: false, state: page.state }),
    };
    emailUpdateBookmark = bookmark;
    try {
      await bookmark.done;
    } finally {
      if (emailUpdateBookmark === bookmark) emailUpdateBookmark = undefined;
    }
  }
  async function restoreSettingsBookmark(parent: URL) {
    const bookmark = new SvelteURL(parent.href);
    bookmark.hash = "email-updates";
    try {
      await replaceEmailUpdateBookmark(bookmark);
    } catch {
      editorNavigationFailed = true;
    }
  }
  async function followDestination(target: NavigationDestination) {
    if (emailUpdateBookmark) await emailUpdateBookmark.done;
    if (target.kind === "organization-back") {
      if (target.isCurrent()) await target.follow();
    } else if (target.kind === "history") history.go(target.delta);
    else if (target.kind === "email-update-back") {
      if (!target.isCurrent()) return;
      const parent = new SvelteURL(target.href);
      const settings = parent.hash === "#email-updates";
      parent.hash = "";
      if (
        isPreviousEmailUpdatePage(target.href) ||
        (settings && isPreviousEmailUpdatePage(parent.href))
      ) {
        // Back → dismiss settings → Forward leaves the right parent behind us,
        // but without its dialog bookmark. Reopen it on the same entry.
        if (settings)
          returningToEmailSettings = {
            from: page.url.href,
            pathname: parent.pathname,
          };
        window.history.back();
      } else await goto(target.href, emailUpdateReplaceOptions());
    } else if (target.kind === "email-updates") {
      if (!target.isCurrent()) return;
      // Only bookmark this history entry once every editor has agreed to leave.
      // The activity tab can be local rather than reflected in the current URL.
      const { origin } = target;
      if (origin.href !== page.url.href) {
        await replaceEmailUpdateBookmark(origin);
        if (!target.isCurrent() || page.url.href !== origin.href) return;
      }
      await goto(target.href, {
        state:
          "navigation" in window ? undefined : emailUpdatePushState(origin),
      });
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
  async function continueAfterEditor({
    target,
    leavesSetup,
  }: {
    target: NavigationDestination;
    leavesSetup: boolean;
  }) {
    // Let the closed editor unregister and release its focus scope. Ask each
    // remaining layer before replaying: in particular, history.go is async
    // and must not run once per editor or skip past the intended entry.
    await tick();
    if ("isCurrent" in target && !target.isCurrent()) return;
    const pageNeedsDecision = dirty && leavesSetup;
    const next = activeDialogEditor(pageNeedsDecision);
    if (next) {
      next.requestClose(() => {
        void continueAfterEditor({ target, leavesSetup });
      });
    } else if (pageNeedsDecision) {
      if (!pendingWrite) ask(target);
    } else {
      try {
        await followDestination(target);
      } catch {
        editorNavigationFailed = true;
      }
    }
  }
  function followEmailUpdateBack(event: MouseEvent) {
    const link = event.currentTarget;
    if (!isSameTabClick(event) || !(link instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    const session = participantSession;
    const origin = page.url.href;
    void continueAfterEditor({
      target: {
        kind: "email-update-back",
        href: link.href,
        isCurrent: () =>
          session === participantSession && origin === page.url.href,
      },
      leavesSetup: true,
    });
  }
  function navigateToEmailUpdates({
    href,
    origin,
  }: {
    href: string;
    origin: URL;
  }) {
    if (emailUpdateBookmark || navigating.to || decision) return;
    const session = participantSession;
    const pathname = page.url.pathname;
    void continueAfterEditor({
      target: {
        kind: "email-updates",
        href,
        origin,
        isCurrent: () =>
          session === participantSession && pathname === page.url.pathname,
      },
      leavesSetup: true,
    });
  }
  const openEmailUpdates: OpenEmailUpdates = (view) => {
    const scope = emailUpdateScope;
    if (scope)
      navigateToEmailUpdates({
        href: emailUpdateHref({
          ...scope,
          view: view === "new" ? view : undefined,
        }),
        origin: emailUpdateBookmarkUrl({
          current: page.url,
          scope,
          settings: true,
        }),
      });
  };

  async function clearEmailUpdatesHash() {
    if (
      page.url.hash !== "#email-updates" ||
      navigating.to ||
      emailUpdateBookmark
    )
      return;
    const session = participantSession;
    const url = new SvelteURL(page.url.href);
    url.hash = "";
    try {
      await replaceEmailUpdateBookmark(url);
      if (
        page.url.href === url.href &&
        participantSession === session &&
        document.activeElement === document.body
      ) {
        // A direct link, reload, or browser Back has no live dialog opener.
        if (isProjectDraft) focusSelectedTab();
        else projectSettingsButton?.focus({ preventScroll: true });
      }
    } catch {
      editorNavigationFailed = true;
    }
  }
  beforeNavigate((navigation) => {
    const { from, to } = navigation;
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
          accountSettingsPrevious: from.url.href,
          accountSettingsBase: isAccountSettingsUrl(from.url)
            ? page.state.accountSettingsBase
            : from.url.href,
        },
      });
      return;
    }
    if (
      navigation.type === "goto" &&
      to?.url.href === emailUpdateBookmark?.url.href
    )
      return;
    const leavingSetup =
      navigation.willUnload ||
      from?.url.pathname !== to?.url.pathname ||
      workspaceTab(to?.url.searchParams.get("tab") ?? null) !== selectedTab;
    const pageNeedsDecision = dirty && leavingSetup;
    const dialogEditor = activeDialogEditor(pageNeedsDecision);
    // On browsers without the Navigation API, mark only actual pushes within
    // the email workspace. A copied URL must never authorize history.back().
    const emailUpdateState =
      !("navigation" in window) &&
      navigation.type === "link" &&
      isEmailUpdates &&
      to?.route.id === page.route.id
        ? emailUpdatePushState(page.url)
        : undefined;
    const originState =
      emailUpdateState ??
      privateOrganizationEntry(navigation) ??
      exploreEntryState({ navigation, top: contentRef?.scrollTop ?? 0 });
    const analysisLink =
      navigation.type === "link" &&
      !navigation.willUnload &&
      from &&
      to &&
      from.url.pathname !== to.url.pathname &&
      ((to.url.searchParams.get("tab") === "analysis" &&
        (to.route.id === "/(agora)/project/[projectSlug]/draft/[draftId]" ||
          to.route.id ===
            "/(agora)/participate/[projectSlug]/activity/[conversationId]")) ||
        (to.route.id === "/(agora)/project/[projectSlug]" &&
          surveyQuestionBookmark(to.url)));
    const state = analysisLink
      ? {
          ...originState,
          activityAnalysisPrevious: location.href.slice(location.origin.length),
        }
      : originState;
    const options = state
      ? { state, persistState: !analysisLink && emailUpdateState === undefined }
      : undefined;
    if (!pageNeedsDecision && !dialogEditor) {
      if (options && to) {
        navigation.cancel();
        void goto(to.url, options);
      }
      return;
    }
    if (navigation.type === "leave") {
      navigation.cancel(); // Kit requests the browser's native unload prompt.
      return;
    }
    if (!to) return;
    function guardDestination(target: NavigationDestination) {
      navigation.cancel();
      editorNavigationFailed = false;
      if (dialogEditor) {
        dialogEditor.requestClose(() => {
          void continueAfterEditor({ target, leavesSetup: leavingSetup });
        });
      } else if (!pendingWrite) ask(target);
    }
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
  afterNavigate(({ type, from, to }) => {
    if (type === "goto" && to?.url.href === emailUpdateBookmark?.url.href)
      return;
    const restoreSettings =
      returningToEmailSettings !== undefined &&
      type === "popstate" &&
      from?.url.href === returningToEmailSettings.from &&
      to?.url.pathname === returningToEmailSettings.pathname;
    returningToEmailSettings = undefined;
    editorNavigationFailed = false;
    if (from?.url.pathname !== to?.url.pathname) {
      editTarget = undefined;
      decision = undefined;
      restoreTabFocus = false;
      editor?.edits.discard();
    } else if (
      editTarget?.field === "email-updates" &&
      to?.url.hash !== "#email-updates"
    ) {
      editTarget = undefined;
    }
    settingsTarget = undefined;
    const pin = to && surveyQuestionBookmark(to.url);
    if (pin && to.route.id === "/(agora)/project/[projectSlug]/draft/[draftId]")
      editTarget = { field: "survey", pin, opener: undefined };
    else if (editTarget?.field === "survey") editTarget = undefined;
    if (
      (restoreSettings || to?.url.hash === "#email-updates") &&
      to.params?.projectSlug
    ) {
      if (restoreSettings && to.url.hash !== "#email-updates")
        void restoreSettingsBookmark(to.url);
      if (to.route.id === "/(agora)/project/[projectSlug]") {
        settingsTarget = {
          projectSlug: to.params.projectSlug,
          section: "email-updates",
        };
      } else if (
        to.route.id === "/(agora)/project/[projectSlug]/draft/[draftId]"
      ) {
        editTarget = { field: "email-updates", opener: undefined };
      }
    }
    createOpen = false;
    shareOpen = false;
    if (
      to?.route.id === "/(agora)/project/[projectSlug]" &&
      to.params?.projectSlug === navigationFailedProject?.projectSlug
    ) {
      navigationFailedProject = undefined;
    }
  });

  async function created(project: WorkspaceProject): Promise<void> {
    createOpen = false;
    navigationFailedProject = undefined;
    try {
      await goto(localizeHref(`/project/${project.projectSlug}`));
    } catch {
      navigationFailedProject = project;
    }
  }

  async function resetProjects(): Promise<void> {
    if (!workspace.reset()) return;
    participantSession = createParticipantSession(participantOwner);
    createOpen = false;
    settingsTarget = undefined;
    shareOpen = false;
    navigationFailedProject = undefined;
    if (workspace.status.kind === "error") await workspace.initialize();
    if (page.params.projectSlug) {
      try {
        await goto(localizeHref("/projects"));
      } catch {
        // The current detail also derives from the cleared list and becomes unavailable.
      }
    }
  }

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
      destination: workspace.hasMockControls
        ? { kind: "link", href: exploreHref() }
        : { kind: "unavailable" },
    },
    ...(notificationsLink ? [notificationsLink] : []),
  ] satisfies AppShellProps["navigation"]);
</script>

{#snippet projectHeaderStart()}
  <!-- Browser history and sidebar links can switch the page without selecting
       a popup item. Its open state and search belong to the previous page. -->
  {#key page.url.pathname}
    {#if currentConversationLink && currentProject}
      {@const title = compactPage
        ? compactPage.title.trim() || currentConversationLink.label
        : currentConversationLink.label}
      <WorkspaceSwitcher
        current={currentConversationLink}
        visibleTitle={compactPage && title}
        {dir}
        heading={currentProject.projectTitle}
        popupLabel={m.project_create_conversations()}
        triggerLabel={m.project_workspace_switch_activity({ title })}
        items={conversationLinks}
      >
        {#snippet icon(conversation: (typeof conversationLinks)[number])}
          <ConversationBadge
            kind={conversation.kind}
            method={conversation.method}
            variant="icon"
          />
        {/snippet}
      </WorkspaceSwitcher>
    {:else if currentProjectLink && !isProjectDraft}
      <WorkspaceSwitcher
        current={currentProjectLink}
        visibleTitle={compactPage?.title}
        {dir}
        heading={m.app_nav_projects()}
        triggerLabel={m.project_workspace_switch_project({
          title: currentProjectLink.label,
        })}
        items={projects}
      >
        {#snippet icon()}<NavigationIcon name="folder" {dir} />{/snippet}
      </WorkspaceSwitcher>
    {/if}
  {/key}
{/snippet}

{#snippet emailUpdateShortcut()}
  {#if emailUpdateScope}
    {@const scope = emailUpdateScope}
    {@const href = emailUpdateHref({
      ...scope,
      view: "new",
      from: scope.activityId ? "activity" : "project",
    })}
    <Button
      variant="neutral"
      size="icon"
      class={scope.activityId
        ? undefined
        : "max-h-9.5 min-h-9.5 max-w-9.5 text-base"}
      {href}
      disabled={pendingWrite}
      aria-label={m.email_update_create()}
      title={m.email_update_create()}
      onclick={(event: MouseEvent) => {
        if (!isSameTabClick(event)) return;
        event.preventDefault();
        navigateToEmailUpdates({
          href,
          origin: emailUpdateBookmarkUrl({
            current: page.url,
            scope,
            settings: false,
          }),
        });
      }}
    >
      <Icon name="mail" size={20} />
    </Button>
  {/if}
{/snippet}

{#snippet projectActions()}
  {#if activityIdentity && draftSettings && content && currentProject}
    {@const project = currentProject}
    {#key activityIdentity.id}
      <ConversationPublicationControls
        settings={draftSettings}
        {content}
        manualStatementCount={createdActivity?.linkedSourceAtPublish ||
        createdActivity?.linkedConversation
          ? undefined
          : content.statements.length}
        project={participantProject(project)}
        setup={publicationSetup}
        {linkedSource}
        {projectSources}
        {createBlockedReason}
        {blockedReasonId}
        status={createdActivity?.status ?? "draft"}
        destination={createdActivity
          ? {
              projectSlug: project.projectSlug,
              conversationId: createdActivity.id,
            }
          : undefined}
        pending={pendingWrite}
        {dirty}
        onstatus={changeStatus}
        onvisibility={(opener: HTMLElement) => {
          editDraft({ field: "visibility", opener });
        }}
        oncreate={publish}
        onsettings={editName}
        {emailUpdateShortcut}
        {dir}
      />
    {/key}
  {:else if currentProject && page.route.id === "/(agora)/project/[projectSlug]"}
    <Button
      bind:ref={projectSettingsButton}
      variant="neutral"
      size="icon"
      class="max-h-9.5 min-h-9.5 max-w-9.5 text-base"
      aria-label={m.project_detail_settings()}
      aria-haspopup="dialog"
      onclick={() => {
        openProjectSettings({
          projectSlug: currentProject.projectSlug,
          section: "details",
        });
      }}
    >
      <img src={settingsIcon} alt="" />
    </Button>
    {@render emailUpdateShortcut()}
    {#key currentProject.projectSlug}
      <ProjectShareControl
        project={currentProject}
        direction={dir}
        pending={workspace.isUpdatingProject}
        onDirectoryVisibilityChange={workspace.setProjectDirectoryVisibility}
        bind:open={shareOpen}
      />
    {/key}
  {/if}
{/snippet}

{#snippet participantActions()}
  <LanguageSwitcher variant="header" />
{/snippet}

{#snippet headerEdits()}
  <Button
    size="control"
    variant="neutral"
    aria-haspopup="dialog"
    disabled={pendingWrite}
    class="
      min-w-0
      max-sm:flex-1
    "
    onclick={() => {
      ask({ kind: "discard" });
    }}
    ><span class="min-w-0 wrap-anywhere whitespace-normal"
      >{m.editor_discard_changes()}</span
    ></Button
  >
  <Button
    size="control"
    variant="solid"
    disabled={pendingWrite}
    class="
      min-w-0
      max-sm:flex-1
    "
    onclick={saveFromHeader}
    ><span class="min-w-0 wrap-anywhere whitespace-normal"
      >{m.conversation_settings_save()}</span
    ></Button
  >
{/snippet}

<div
  {dir}
  class={[
    "flex h-dvh min-h-80 flex-col",
    {
      "[--app-shell-content-background:var(--sky-white)]":
        isProjectDetail && !activityIdentity,
      "[--app-shell-content-background:var(--sky-lightest)]":
        !!activityIdentity,
    },
  ]}
>
  {#if active === "notifications" ? inbox?.preview : workspace.hasMockControls && (active === "projects" || isProjectDetail || participant)}
    <aside
      class={[
        `
          flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b
          border-sky-lighter bg-primary-lightest px-6 py-2 font-sans text-xs
          text-ink-dark
          [&_p]:m-0 [&_p]:min-w-[min(240px,100%)] [&_p]:flex-1
        `,
        activityIdentity &&
          `
            max-md:gap-x-2 max-md:gap-y-1 max-md:px-3 max-md:py-1
            max-md:[&_p]:min-w-[min(11rem,100%)]
          `,
      ]}
      aria-label="Mock"
    >
      <p
        >{participant || active === "notifications"
          ? m.participant_preview_notice()
          : m.project_create_mock_warning()}</p
      >
      {#if !participant && active !== "notifications"}
        <Button
          variant="neutral"
          size="sm"
          class="
            max-md:h-auto max-md:min-h-8 max-md:max-w-full
            max-md:whitespace-normal
          "
          disabled={!workspace.canReset}
          onclick={resetProjects}>{m.project_create_mock_reset()}</Button
        >
        {#if workspace.resetError}<p role="alert">
            {m.project_create_mock_reset_error()}
          </p>{/if}
      {/if}
    </aside>
  {/if}
  {#if navigationFailedProject}
    <p class="m-0 px-6 py-2" role="status">
      {m.project_create_navigation_error()}
      <a href={localizeHref(`/project/${navigationFailedProject.projectSlug}`)}
        >{navigationFailedProject.projectTitle}</a
      >
    </p>
  {/if}
  {#if editorNavigationFailed}
    <p class="m-0 px-6 py-2 text-red-darkest" role="alert">
      {m.authoring_action_failed()}
    </p>
  {/if}
  <div class="min-h-0 flex-1">
    <ConversationWorkspace
      bind:tabsRef
      {tabs}
      value={selectedTab}
      onValueChange={chooseTab}
      label={m.draft_preview_sections()}
      {dir}
    >
      {#snippet layout(list: Snippet, panels: Snippet)}
        <WorkspaceSettings
          {dir}
          account={auth.account}
          deletion={auth.deletion}
          accountLocation={isAccountSettingsUrl(page.url)}
          accountAction={getAccountAction(page.url)}
          accountHref={(action: AccountAction | undefined) =>
            accountSettingsUrl({ url: page.url, open: true, action }).href}
          onbackToAccount={(fromPhoneCode = false) => {
            const parent = accountSettingsUrl({ url: page.url, open: true });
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
            const details = accountSettingsUrl({ url: page.url, open: true });
            const previous = page.state.accountSettingsPrevious;
            if (
              page.state.accountSettingsBase === parent.href &&
              (previous === parent.href || previous === details.href) &&
              backThroughWorkspaceEntries(
                previous === parent.href
                  ? [parent.href]
                  : [details.href, parent.href],
              )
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
              accountActions={auth.accountActions && {
                ...auth.accountActions,
                rememberSettingsOpener,
              }}
              {onsettings}
              {navigation}
              {dir}
              {active}
              {projects}
              {participant}
              {back}
              {compactPage}
              bind:contentRef
              headerCenter={activityIdentity ? list : undefined}
              headerStart={isProjectDetail &&
              !isEmailUpdates &&
              (isProjectDraft ? currentConversationLink : currentProjectLink)
                ? projectHeaderStart
                : undefined}
              header={participant
                ? participantActions
                : dirty
                  ? { actions: projectActions, edits: headerEdits }
                  : isProjectDetail &&
                      !isEmailUpdates &&
                      (!isProjectDraft || activityIdentity)
                    ? projectActions
                    : undefined}
              oncreateproject={workspace.status.kind === "ready"
                ? openCreateProject
                : undefined}
            >
              {#if activityIdentity}
                {#if selectedTab !== "setup" && currentConversationLink}
                  <!-- Moderation and analysis have no in-content activity heading. -->
                  <div
                    aria-hidden="true"
                    {@attach observeTitle({
                      title:
                        draftSettings?.title ?? currentConversationLink.label,
                    })}
                  ></div>
                {/if}
                {@render panels()}
              {:else if participant}
                {#key participantView}{@render pageContent()}{/key}
              {:else}
                {@render pageContent()}
              {/if}
            </AppShell>
          {/snippet}
        </WorkspaceSettings>
      {/snippet}
      {#snippet panel()}
        {#if currentDraft}
          <p
            role="status"
            id={blockedReasonId}
            class={createBlockedReason ? "text-sm text-ink-dark" : "sr-only"}
            >{createBlockedReason ?? ""}</p
          >
        {/if}
        {#if dirty && !decision && editor?.edits.saveFailed}
          <p role="alert" class="text-sm text-red-darkest"
            >{m.authoring_action_failed()}</p
          >
        {/if}
        {@render pageContent()}
      {/snippet}
    </ConversationWorkspace>
  </div>
  <!-- Do not mount a blank-owner form while the demo identity is resolving:
       replacing it after the first keystroke would discard the creator's draft. -->
  {#if createOpen && workspace.status.kind === "ready" && (!workspace.hasMockControls || auth.account)}{#key readOrganizations()}
      <ProjectCreateDialog
        api={workspace.status.api}
        oncreated={created}
        bind:open={createOpen}
      />
    {/key}{/if}
  {#if activeSettings && currentProject && workspace.status.kind === "ready"}{#key readOrganizations()}
      <ProjectSettingsDialog
        project={currentProject}
        canOpenOrganizationWorkspace={auth.canOpenOrganizationWorkspace}
        canDelete={workspace.canDelete({
          projectSlug: currentProject.projectSlug,
          kind: "project",
        })}
        canManageOwners={readOrganizations()?.canManageOwners(
          currentProject.ownerOrganizationSlugs,
        ) ?? false}
        section={activeSettings.section}
        api={workspace.status.api}
        direction={dir}
        pending={workspace.isUpdatingProject}
        onsave={workspace.updateProject}
        onEmailUpdates={emailUpdateScope ? openEmailUpdates : undefined}
        bind:open={
          () => settingsOpen,
          (value: boolean) => {
            if (!value) {
              settingsTarget = undefined;
              void clearEmailUpdatesHash();
            }
          }
        }
      />
    {/key}{/if}
  {#snippet saveConfirmation()}
    {#if activityIdentity}
      {#key activityIdentity.id}<ActivityChangeReview
          bind:this={saveReview}
          {dir}
        />{/key}
    {/if}
  {/snippet}
  {#if !activeEditTarget && !decision}{@render saveConfirmation()}{/if}
  {#if activeEditTarget && savedSettings && activityIdentity && currentProject}
    {#key activeEditTarget}
      <ConversationSettingsDialog
        {saveConfirmation}
        deletion={workspace.canDelete({
          projectSlug: currentProject.projectSlug,
          kind: "conversation",
        })
          ? {
              kind: "conversation",
              projectSlug: currentProject.projectSlug,
              conversation: {
                id: activityIdentity.id,
                title: savedSettings.title,
                status: createdActivity?.status ?? "draft",
              },
            }
          : undefined}
        {projectSources}
        linkedSourceId={savedSettings.linkedConversation?.sourceId}
        settings={savedSettings}
        switchCurrentResult={!!createdActivity &&
          hasSwitchableClosedResult({
            conversation: createdActivity,
            hasMappingAnalysis: !!workspace.getPolisAnalysis(
              createdActivity.id,
            ),
            previewPrioritizationAnalysis:
              workspace.status.kind === "ready"
                ? workspace.status.api.previewPrioritizationAnalysis
                : undefined,
          })}
        comparisonSubmissionsLocked={linkedSource?.conversationType ===
          "gathering"}
        privateAmendmentSource={linkedSource?.responseVisibility ===
          "facilitators"}
        status={createdActivity?.status ?? "draft"}
        pending={pendingWrite}
        project={currentProject}
        target={activeEditTarget}
        onEmailUpdates={emailUpdateScope ? openEmailUpdates : undefined}
        {dir}
        onclose={(target: ConversationSettingsTarget) => {
          if (editTarget === target) {
            editTarget = undefined;
            void clearEmailUpdatesHash();
          }
        }}
        onapply={saveDialogSettings}
      />
    {/key}
  {/if}
  <EditorDecisionDialog
    saveConfirmation={decision ? saveConfirmation : undefined}
    mode={decision
      ? decision.target.kind === "discard"
        ? "published-discard"
        : "published-leave"
      : undefined}
    errorMessage={decision?.status === "failed"
      ? m.authoring_action_failed()
      : undefined}
    pending={decision?.status === "pending"}
    {dir}
    onclosefocus={(event: Event) => {
      if (!restoreTabFocus) return;
      restoreTabFocus = false;
      // Automatic tab activation would reopen the leave prompt if focus
      // returned to the originally attempted (but still inactive) tab.
      if (tabsRef?.isConnected) {
        event.preventDefault();
        focusSelectedTab();
      }
    }}
    oncancel={() => (decision = undefined)}
    onresolve={resolveDecision}
  />
</div>
