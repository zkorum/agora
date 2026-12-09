import { createContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import {
  closeMockActivity,
  type CreatedProjectConversation,
  type PublishConversationDraftInput,
  type UpdateCreatedConversationInput,
} from "#lib/api/agora/conversation-setup.js";
import {
  createProjectsRuntime,
  type ProjectsRuntime,
} from "#lib/api/agora/create-projects-api.js";
import { projectLinkedConversationSources } from "#lib/api/agora/linked-conversation-sources.js";
import {
  hasPublicGatheringResponses,
  type ParticipantConversationCard,
  participantProject,
} from "#lib/api/agora/participant-project.js";
import {
  type ConversationExportRequester,
  type CreateProjectConversationDraftInput,
  projectActivityStatusCounts,
  type ProjectConversationDraft,
  projectConversationOrderSources,
  type ProjectsApi,
  type ProjectSettingsTarget,
  type ProjectWorkspaceSnapshot,
  type SetProjectDirectoryVisibilityInput,
  type UpdateProjectSettingsInput,
  type WorkspaceDeletionTarget,
} from "#lib/api/agora/projects.js";
import * as m from "#lib/paraglide/messages.js";
import {
  participantConversationHref,
  participantProjectHref,
} from "$logic/agora/participant-paths.js";
import {
  initialConversationOrder,
  orderAfterLink,
  type ProjectConversationOrder,
} from "$logic/agora/project-conversation-order.js";
import type { WorkspaceProject } from "$logic/agora/project-creation.js";
import type { SubmittedQvBallot } from "$logic/agora/qv-allocation.js";

import type { createEmailUpdateHistory } from "./email-update-history.js";
import { createLocalParticipantGathering } from "./local-participant-gathering.js";
import { createParticipantOnboarding } from "./participant-onboarding.js";
import type { createParticipationHistory } from "./participation-history.svelte.js";

type WorkspaceProjectsStatus<Api> =
  | { kind: "idle" | "loading" | "unavailable" | "error" }
  | { kind: "ready"; api: Api };

type WorkspaceClient = Pick<
  ProjectsApi,
  | "getCreationOptions"
  | "create"
  | "getOpinionReportTarget"
  | "getComparisonReportTarget"
  | "previewPrioritizationAnalysis"
>;

export function createWorkspaceProjects({
  loadRuntime = createProjectsRuntime,
  viewingDirectory = () => false,
}: {
  loadRuntime?: typeof createProjectsRuntime;
  viewingDirectory?: () => boolean;
} = {}) {
  let status = $state.raw<WorkspaceProjectsStatus<ProjectsApi>>({
    kind: "idle",
  });
  let projects = $state.raw<readonly WorkspaceProject[]>([]);
  let previewLink = $state.raw<ProjectsRuntime["previewLink"]>();
  let shareDestination =
    $state.raw<ProjectsRuntime["participantShareDestination"]>();
  let preview = $state.raw<ProjectsRuntime["participantPreview"]>();
  let publicPreview = $state.raw<ProjectsRuntime["publicParticipantPreview"]>();
  let explore = $state.raw<ProjectsRuntime["explore"]>();
  const exploreOrganizations = $derived(explore?.organizations ?? []);
  const listedBySlug = $derived(
    new SvelteMap(
      exploreOrganizations.map((org) => [org.organizationSlug, org]),
    ),
  );
  let historyExamples = $state.raw<ProjectsRuntime["historyExamples"]>();
  // An imported preview is a link capability, not a directory publication.
  const exploreProjects = $derived([
    ...(explore?.projects ?? []),
    ...projects
      .filter(
        (project) =>
          project.directoryVisibility === "listed" &&
          !publicPreview?.(project.projectSlug),
      )
      .map((project) => ({
        project: participantProject(project),
        createdAt: project.createdAt,
        weeklyParticipantCount: undefined,
        activityCount: publishedByProject.get(project.projectSlug)?.size ?? 0,
      })),
  ]);
  function previewFor(projectSlug: string) {
    // The portable fixture always owns its published slug, including when
    // History is the first route and an unrelated preview is saved in this tab.
    return (
      publicPreview?.(projectSlug) ??
      (!viewingDirectory() && preview?.project.projectSlug === projectSlug
        ? preview
        : undefined)
    );
  }
  let drafts = $state.raw<readonly ProjectConversationDraft[]>([]);
  let conversations = $state.raw<readonly CreatedProjectConversation[]>([]);
  const conversationOrders = new SvelteMap<string, ProjectConversationOrder>();
  let polisAnalysisByConversationId =
    $state.raw<ProjectWorkspaceSnapshot["polisAnalysisByConversationId"]>();
  let gatheringParticipantResponsesByConversationId =
    $state.raw<
      ProjectWorkspaceSnapshot["gatheringParticipantResponsesByConversationId"]
    >();
  const noParticipantResponses = [] as const;
  const publishedByProject = $derived.by(() => {
    const groups = new SvelteMap<
      string,
      SvelteMap<string, CreatedProjectConversation>
    >();
    for (const row of conversations) {
      const group = groups.get(row.projectSlug);
      if (group) group.set(row.id, row);
      else groups.set(row.projectSlug, new SvelteMap([[row.id, row]]));
    }
    return groups;
  });
  function publishedRows(projectSlug: string) {
    const group = publishedByProject.get(projectSlug);
    if (!group) return [];
    return getConversationOrder(projectSlug).ids.flatMap((id) => {
      const row = group.get(id);
      return row ? [row] : [];
    });
  }
  function publicWorkspaceProject(projectSlug: string) {
    const project = projects.find((item) => item.projectSlug === projectSlug);
    return project && participantProject(project);
  }
  function getParticipantPolisAnalysis({
    projectSlug,
    id,
  }: Pick<ParticipantConversationCard, "projectSlug" | "id">) {
    // The preview and facilitator workspace can describe the same activity
    // at different points in time. Don't fill preview gaps with local data.
    const shared = previewFor(projectSlug);
    if (shared)
      return shared.sampleAnalysisIds.has(id) ? shared.analysis : undefined;
    return polisAnalysisByConversationId?.[id];
  }
  const activityCounts = $derived.by(() => {
    const counts = new SvelteMap<string, number>();
    for (const activities of [drafts, conversations]) {
      for (const { projectSlug } of activities) {
        counts.set(projectSlug, (counts.get(projectSlug) ?? 0) + 1);
      }
    }
    return counts;
  });
  let resetMock = $state.raw<ProjectsRuntime["resetMock"]>();
  let resetError = $state(false);
  // Order saves and snapshot replacements must not overlap any other write.
  let exclusiveOperationPending = $state(false);
  let isUpdatingProject = $state(false);
  // These commands can change order membership or dependencies; apply their
  // results in the same order as the provider.
  let draftWrite = $state<"create" | "settings" | "publish">();
  let isUpdatingCreatedConversation = $state(false);
  const hasPendingWrite = $derived(
    exclusiveOperationPending ||
      isUpdatingProject ||
      draftWrite !== undefined ||
      isUpdatingCreatedConversation,
  );
  const canReset = $derived(
    (status.kind === "ready" || status.kind === "error") &&
      resetMock !== undefined &&
      !hasPendingWrite,
  );
  const clientStatus = $derived.by(
    (): WorkspaceProjectsStatus<WorkspaceClient> => {
      const active = status;
      if (active.kind !== "ready") return { kind: active.kind };
      const { api } = active;
      return {
        kind: "ready",
        api: {
          getCreationOptions: () => api.getCreationOptions(),
          getOpinionReportTarget: api.getOpinionReportTarget?.bind(api),
          getComparisonReportTarget: api.getComparisonReportTarget?.bind(api),
          previewPrioritizationAnalysis:
            api.previewPrioritizationAnalysis?.bind(api),
          async create(input) {
            // A dialog opened before a reset no longer owns this workspace.
            // Creation can also return an existing project, so serialize it
            // with settings and visibility writes.
            if (
              status !== active ||
              isUpdatingProject ||
              exclusiveOperationPending
            )
              throw new Error("Workspace is busy or has changed");
            isUpdatingProject = true;
            try {
              const result = await api.create(input);
              if (result.success) upsertProject(result.project);
              return result;
            } finally {
              isUpdatingProject = false;
            }
          },
        },
      };
    },
  );

  function applySnapshot(snapshot: ProjectWorkspaceSnapshot): void {
    ({
      projects,
      drafts,
      conversations,
      polisAnalysisByConversationId,
      gatheringParticipantResponsesByConversationId,
    } = snapshot);
    conversationOrders.clear();
    for (const [slug, order] of Object.entries(
      snapshot.conversationOrders ?? {},
    ))
      conversationOrders.set(slug, order);
  }

  function getConversationOrder(projectSlug: string): ProjectConversationOrder {
    return (
      conversationOrders.get(projectSlug) ??
      initialConversationOrder(
        projectConversationOrderSources({ projectSlug, conversations, drafts }),
      )
    );
  }

  async function saveConversationOrder(
    input: Parameters<ProjectsApi["saveConversationOrder"]>[0],
  ): Promise<"saved" | "conflict" | "invalid" | "failed"> {
    if (status.kind !== "ready" || hasPendingWrite) return "failed";
    if (
      getConversationOrder(input.projectSlug).revision !==
      input.expectedRevision
    )
      return "conflict";
    exclusiveOperationPending = true;
    try {
      const result = await status.api.saveConversationOrder(input);
      if (result.status === "saved")
        conversationOrders.set(input.projectSlug, result.order);
      return result.status;
    } catch {
      return "failed";
    } finally {
      exclusiveOperationPending = false;
    }
  }

  async function replaceWorkspaceSnapshot(
    request: (
      api: ProjectsApi,
    ) => Promise<ProjectWorkspaceSnapshot | undefined>,
  ): Promise<ProjectWorkspaceSnapshot | undefined> {
    if (status.kind !== "ready" || hasPendingWrite) return undefined;
    exclusiveOperationPending = true;
    try {
      const snapshot = await request(status.api);
      if (snapshot) applySnapshot(snapshot);
      return snapshot;
    } catch {
      return undefined;
    } finally {
      exclusiveOperationPending = false;
    }
  }

  async function reloadConversationOrder(
    projectSlug: string,
  ): Promise<boolean> {
    const snapshot = await replaceWorkspaceSnapshot((api) =>
      api.loadWorkspace(),
    );
    return (
      snapshot?.projects.some(
        (project) => project.projectSlug === projectSlug,
      ) ?? false
    );
  }

  function getLinkedConversationSources(projectSlug: string) {
    const sources = projectLinkedConversationSources({
      projectSlug,
      projects,
      drafts,
      conversations,
      gatheringParticipantResponsesByConversationId,
      polisAnalysisByConversationId,
      untitled: m.project_workspace_activity_untitled(),
    });
    const byId = new SvelteMap(sources.map((source) => [source.id, source]));
    return getConversationOrder(projectSlug).ids.flatMap((id) => {
      const source = byId.get(id);
      return source ? [source] : [];
    });
  }

  function upsertProject(project: WorkspaceProject): void {
    const existing = projects.findIndex(
      (item) =>
        item.projectId === project.projectId ||
        item.projectSlug === project.projectSlug,
    );
    if (existing < 0) {
      projects = [...projects, project];
      return;
    }
    projects = [
      ...projects.slice(0, existing),
      project,
      ...projects
        .slice(existing + 1)
        .filter(
          (item) =>
            item.projectId !== project.projectId &&
            item.projectSlug !== project.projectSlug,
        ),
    ];
  }

  async function writeProject(
    write: (api: ProjectsApi) => Promise<WorkspaceProject | undefined>,
  ): Promise<WorkspaceProject | undefined> {
    if (
      status.kind !== "ready" ||
      isUpdatingProject ||
      exclusiveOperationPending
    )
      return undefined;
    isUpdatingProject = true;
    try {
      const saved = await write(status.api);
      if (saved !== undefined) upsertProject(saved);
      return saved;
    } finally {
      isUpdatingProject = false;
    }
  }

  function updateProject(
    input: UpdateProjectSettingsInput,
  ): Promise<WorkspaceProject | undefined> {
    return writeProject((api) => api.updateProjectSettings(input));
  }

  function setProjectDirectoryVisibility(
    input: SetProjectDirectoryVisibilityInput,
  ): Promise<WorkspaceProject | undefined> {
    return writeProject((api) => api.setProjectDirectoryVisibility(input));
  }

  function saveProjectSurvey(
    input: Parameters<ProjectsApi["saveProjectSurvey"]>[0],
  ): Promise<WorkspaceProject | undefined> {
    return writeProject((api) => api.saveProjectSurvey(input));
  }

  async function appendDraft(
    write: (api: ProjectsApi) => Promise<ProjectConversationDraft | undefined>,
  ): Promise<ProjectConversationDraft | undefined> {
    if (
      status.kind !== "ready" ||
      draftWrite !== undefined ||
      exclusiveOperationPending
    )
      return undefined;
    draftWrite = "create";
    try {
      const draft = await write(status.api);
      if (draft !== undefined) {
        const order = getConversationOrder(draft.projectSlug);
        conversationOrders.set(draft.projectSlug, {
          ids: [...order.ids, draft.id],
          revision: order.revision + 1,
        });
        drafts = [draft, ...drafts];
      }
      return draft;
    } finally {
      draftWrite = undefined;
    }
  }

  // Capture the order before replacing the draft. In particular, publishing
  // an old draft with no stored order must not move it to the front of the list.
  function rememberDraftOrder({
    projectSlug,
    id,
    sourceId,
    publishing = false,
  }: {
    projectSlug: string;
    id: string;
    sourceId: string | undefined;
    publishing?: boolean;
  }) {
    const previousSourceId = drafts.find((draft) => draft.id === id)
      ?.editorSettings?.linkedConversation?.sourceId;
    // An ordinary content edit does not affect the order or its revision.
    // Publication needs to freeze the historical fallback before membership
    // moves from the draft collection to the published collection.
    const sameSource = sourceId === previousSourceId;
    if (sameSource && (!publishing || conversationOrders.has(projectSlug)))
      return;
    const order = getConversationOrder(projectSlug);
    conversationOrders.set(
      projectSlug,
      sameSource
        ? order
        : orderAfterLink({
            order,
            id,
            sourceId,
            previousSourceId,
            sources: projectConversationOrderSources({
              projectSlug,
              conversations,
              drafts,
            }),
          }),
    );
  }

  function reflectMappingClosures({
    projectSlug,
    closeMappingIds,
  }: {
    projectSlug: string;
    closeMappingIds?: string[];
  }) {
    if (!closeMappingIds?.length) return;
    const ids = new SvelteSet(closeMappingIds.map((id) => id.toLowerCase()));
    conversations = conversations.map((row) =>
      row.projectSlug === projectSlug &&
      row.setup.conversationType === "polis" &&
      row.status === "open" &&
      ids.has(row.id.toLowerCase())
        ? closeMockActivity(row)
        : row,
    );
  }

  function replaceDraft(saved: ProjectConversationDraft) {
    rememberDraftOrder({
      projectSlug: saved.projectSlug,
      id: saved.id,
      sourceId: saved.editorSettings?.linkedConversation?.sourceId,
    });
    drafts = drafts.map((draft) => (draft.id === saved.id ? saved : draft));
  }

  function saveConversationDraftSetup(
    input: Parameters<ProjectsApi["saveConversationDraftSetup"]>[0],
  ): boolean {
    if (
      status.kind !== "ready" ||
      draftWrite !== undefined ||
      exclusiveOperationPending
    )
      return false;
    try {
      const saved = status.api.saveConversationDraftSetup(input);
      if (!saved) return false;
      reflectMappingClosures(input);
      replaceDraft(saved);
      return true;
    } catch {
      return false;
    }
  }

  async function saveConversationDraftSettings(
    input: Parameters<ProjectsApi["saveConversationDraftSettings"]>[0],
  ): Promise<ProjectConversationDraft | undefined> {
    if (
      status.kind !== "ready" ||
      draftWrite !== undefined ||
      exclusiveOperationPending
    )
      return undefined;
    draftWrite = "settings";
    try {
      const saved = await status.api.saveConversationDraftSettings(input);
      if (saved) {
        reflectMappingClosures(input);
        replaceDraft(saved);
      }
      return saved;
    } finally {
      draftWrite = undefined;
    }
  }

  async function publishConversationDraft(
    input: PublishConversationDraftInput,
  ): Promise<CreatedProjectConversation | undefined> {
    if (
      status.kind !== "ready" ||
      draftWrite !== undefined ||
      exclusiveOperationPending ||
      isUpdatingCreatedConversation
    )
      return undefined;
    draftWrite = "publish";
    try {
      const created = await status.api.publishConversationDraft(input);
      if (created !== undefined) {
        reflectMappingClosures(input);
        // Reflect only the records changed by this successful command. A second
        // workspace load could fail after publication or replace unrelated edits.
        const closedSourceId = created.linkedConversation?.closeSourceOnPublish
          ? created.linkedConversation.sourceId
          : undefined;
        rememberDraftOrder({
          projectSlug: created.projectSlug,
          id: created.id,
          sourceId: created.linkedConversation?.sourceId,
          publishing: true,
        });
        conversations = [
          created,
          ...conversations.map((source): CreatedProjectConversation =>
            source.projectSlug === created.projectSlug &&
            source.id === closedSourceId &&
            source.status === "open"
              ? closeMockActivity(source)
              : source,
          ),
        ];
        if (created.copiedParticipantResponses?.length)
          gatheringParticipantResponsesByConversationId = new SvelteMap(
            gatheringParticipantResponsesByConversationId,
          ).set(created.id, created.copiedParticipantResponses);
        drafts = drafts.filter(({ id }) => id !== created.id);
      }
      return created;
    } finally {
      draftWrite = undefined;
    }
  }

  async function updateCreatedConversation(
    input: UpdateCreatedConversationInput,
  ): Promise<CreatedProjectConversation | undefined> {
    if (
      status.kind !== "ready" ||
      exclusiveOperationPending ||
      isUpdatingCreatedConversation ||
      draftWrite === "publish"
    )
      return undefined;
    isUpdatingCreatedConversation = true;
    try {
      const saved = await status.api.updateCreatedConversation(input);
      if (saved) {
        reflectMappingClosures({
          projectSlug: saved.projectSlug,
          closeMappingIds: input.change.closeMappingIds,
        });
        conversations = conversations.map((item) =>
          item.id === saved.id ? saved : item,
        );
      }
      return saved;
    } finally {
      isUpdatingCreatedConversation = false;
    }
  }

  async function initialize(
    createRuntime: typeof createProjectsRuntime = loadRuntime,
  ): Promise<void> {
    if (status.kind === "loading" || status.kind === "ready") return;
    resetMock = undefined;
    resetError = false;
    status = { kind: "loading" };
    try {
      const runtime = await createRuntime();
      if (!runtime) {
        status = { kind: "unavailable" };
        return;
      }
      resetMock = runtime.resetMock;
      previewLink = runtime.previewLink;
      shareDestination = runtime.participantShareDestination;
      preview = runtime.participantPreview;
      publicPreview = runtime.publicParticipantPreview;
      explore = runtime.explore;
      historyExamples = runtime.historyExamples;
      applySnapshot(await runtime.api.loadWorkspace());
      status = { kind: "ready", api: runtime.api };
    } catch {
      status = { kind: "error" };
    }
  }

  function reset(): boolean {
    resetError = false;
    if (!canReset || !resetMock) return false;
    try {
      applySnapshot(resetMock());
      preview = undefined;
      // Invalidate create callbacks retained by a dialog from before reset.
      if (status.kind === "ready") status = { ...status };
      return true;
    } catch {
      resetError = true;
      return false;
    }
  }

  return {
    get status() {
      return clientStatus;
    },
    get projects() {
      return projects;
    },
    get exploreProjects() {
      return exploreProjects;
    },
    get historyExamples() {
      return historyExamples;
    },
    get exploreOrganizations() {
      return exploreOrganizations;
    },
    getExploreOrganization: (slug: string) => listedBySlug.get(slug),
    getParticipantProject(projectSlug: string) {
      return (
        previewFor(projectSlug)?.project ?? publicWorkspaceProject(projectSlug)
      );
    },
    getParticipantProjectMetrics(projectSlug: string) {
      const shared = previewFor(projectSlug);
      if (shared) {
        // A shared preview is its own snapshot, even if a local slug matches.
        return {
          activityCount: shared.conversations.length,
          createdAt: shared.createdAt,
          weeklyParticipantCount: shared.weeklyParticipantCount,
        };
      }
      return {
        activityCount: publishedByProject.get(projectSlug)?.size ?? 0,
        createdAt: projects.find(
          (project) => project.projectSlug === projectSlug,
        )?.createdAt,
        weeklyParticipantCount: undefined,
      };
    },
    getParticipantConversations(
      projectSlug: string,
    ): readonly ParticipantConversationCard[] {
      return (
        previewFor(projectSlug)?.conversations ?? publishedRows(projectSlug)
      );
    },
    getParticipantConversation({
      projectSlug,
      conversationId,
    }: {
      projectSlug: string;
      conversationId: string;
    }) {
      const shared = previewFor(projectSlug);
      if (shared) {
        const row = shared.conversations.find(
          ({ id }) => id === conversationId,
        );
        return row && "seedIds" in row ? row : undefined;
      }
      return publishedByProject.get(projectSlug)?.get(conversationId);
    },
    participantShareHref({
      projectSlug,
      conversationId,
      source,
    }: {
      projectSlug: string;
      conversationId?: string;
      source: "participant" | "workspace";
    }) {
      if (status.kind !== "ready" || !shareDestination) return undefined;
      const shared =
        source === "participant" ? previewFor(projectSlug) : undefined;
      const project = shared?.project ?? publicWorkspaceProject(projectSlug);
      if (!project) return undefined;
      const destination = shareDestination({
        project,
        conversations: shared?.conversations ?? publishedRows(projectSlug),
        conversationId,
      });
      if (!destination) return undefined;
      return "conversationId" in destination
        ? participantConversationHref(destination)
        : participantProjectHref(destination.projectSlug);
    },
    participantPreviewLink({
      projectSlug,
      conversationId,
      source,
    }: {
      projectSlug: string;
      conversationId?: string;
      source: "participant" | "workspace";
    }) {
      if (!previewLink) return undefined;
      const shared =
        source === "participant" ? previewFor(projectSlug) : undefined;
      if (shared) {
        const analysisIds = shared.sampleAnalysisIds;
        return previewLink({
          project: shared.project,
          conversations: shared.conversations,
          conversationId,
          hasSampleAnalysis: (id) => analysisIds.has(id),
          gatheringResponses: (row) =>
            row.copiedParticipantResponses ?? noParticipantResponses,
        });
      }
      const project = publicWorkspaceProject(projectSlug);
      if (!project) return undefined;
      return previewLink({
        conversationId,
        project,
        conversations: publishedRows(projectSlug),
        hasSampleAnalysis: (id) =>
          polisAnalysisByConversationId?.[id] !== undefined,
        gatheringResponses: ({ id }) =>
          gatheringParticipantResponsesByConversationId?.get(id) ??
          noParticipantResponses,
      });
    },
    get isUpdatingProject() {
      return isUpdatingProject;
    },
    get isCreatingConversationDraft() {
      return draftWrite === "create";
    },
    get isPublishingConversationDraft() {
      return draftWrite === "publish";
    },
    get isSavingConversationDraftSettings() {
      return draftWrite === "settings";
    },
    get isUpdatingCreatedConversation() {
      return isUpdatingCreatedConversation;
    },
    get resetError() {
      return resetError;
    },
    get canReset() {
      return canReset;
    },
    get hasMockControls() {
      return resetMock !== undefined;
    },
    initialize,
    canDelete({
      projectSlug,
      kind,
    }: Pick<WorkspaceDeletionTarget, "projectSlug" | "kind">) {
      const project = projects.find((row) => row.projectSlug === projectSlug);
      return (
        status.kind === "ready" &&
        project !== undefined &&
        status.api.canDelete({ project, kind })
      );
    },
    async deleteWorkspaceItem(target: WorkspaceDeletionTarget) {
      const snapshot = await replaceWorkspaceSnapshot((api) =>
        api.deleteWorkspaceItem(target),
      );
      return snapshot !== undefined;
    },
    updateProject,
    setProjectDirectoryVisibility,
    saveProjectSurvey,
    createConversationDraft: (input: CreateProjectConversationDraftInput) =>
      appendDraft((api) => api.createConversationDraft(input)),
    duplicateConversationDraft: (
      input: Parameters<ProjectsApi["duplicateConversationDraft"]>[0],
    ) => appendDraft((api) => api.duplicateConversationDraft(input)),
    saveConversationDraftSettings,
    saveConversationDraftSetup,
    publishConversationDraft,
    updateCreatedConversation,
    getConversationOrder,
    saveConversationOrder,
    reloadConversationOrder,
    getActivityCount: (projectSlug: string) =>
      activityCounts.get(projectSlug) ?? 0,
    getActivityStatusCounts: (projectSlug: string) =>
      projectActivityStatusCounts({ projectSlug, drafts, conversations }),
    getPolisAnalysis: (conversationId: string) =>
      polisAnalysisByConversationId?.[conversationId],
    getParticipantPolisAnalysis,
    // The demo persona can author a new statement in any local Mapping.
    // Only the matching Riverside activity inherits the persona's old votes.
    get mockParticipantUsername() {
      return status.kind === "ready"
        ? status.api.sampleMappingParticipation?.username
        : undefined;
    },
    getParticipantMappingSample({
      conversation,
      userId,
    }: {
      conversation: CreatedProjectConversation;
      userId: string | undefined;
    }) {
      return status.kind === "ready" &&
        userId === undefined &&
        conversation.setup.conversationType === "polis" &&
        getParticipantPolisAnalysis(conversation)
        ? status.api.sampleMappingParticipation
        : undefined;
    },
    getConversationExports({
      conversation,
      requester,
      source,
    }: {
      conversation: CreatedProjectConversation;
      requester: ConversationExportRequester;
      source: "participant" | "workspace";
    }) {
      if (
        status.kind !== "ready" ||
        conversation.setup.conversationType !== "polis"
      )
        return undefined;
      const preview =
        source === "participant"
          ? previewFor(conversation.projectSlug)
          : undefined;
      return status.api.getConversationExports?.({
        requester,
        target: preview
          ? {
              source: "preview",
              conversation,
              analysis: getParticipantPolisAnalysis(conversation),
            }
          : { source: "workspace", conversationId: conversation.id },
      });
    },
    getGatheringParticipantResponses: (conversationId: string) =>
      gatheringParticipantResponsesByConversationId?.get(conversationId) ??
      noParticipantResponses,
    getPublicGatheringParticipantResponses(
      conversation: CreatedProjectConversation,
    ) {
      if (!hasPublicGatheringResponses(conversation)) return undefined;
      return (
        (previewFor(conversation.projectSlug)
          ? conversation.copiedParticipantResponses
          : gatheringParticipantResponsesByConversationId?.get(
              conversation.id,
            )) ?? noParticipantResponses
      );
    },
    getLinkedConversationSources,
    getCreatedConversation: ({
      projectSlug,
      conversationId,
    }: {
      projectSlug: string;
      conversationId: string;
    }) => publishedByProject.get(projectSlug)?.get(conversationId),
    getCreatedConversations: (projectSlug: string) =>
      conversations.filter((item) => item.projectSlug === projectSlug),
    getConversationDrafts: (
      projectSlug: string,
    ): readonly ProjectConversationDraft[] =>
      drafts.filter((draft) => draft.projectSlug === projectSlug),
    reset,
  };
}

export type WorkspaceProjects = ReturnType<typeof createWorkspaceProjects>;

export type ParticipantOwner =
  | {
      userId: undefined;
      accountStatus: "visitor" | "signed-out";
      readUsername?: never;
    }
  | {
      userId: string;
      accountStatus: "guest" | "signed-in";
      readUsername: (signal: AbortSignal) => Promise<string>;
    };

export function createParticipantSession(
  owner: ParticipantOwner = { userId: undefined, accountStatus: "visitor" },
) {
  return {
    owner,
    ...createParticipantOnboarding(owner),
    gathering: createLocalParticipantGathering(),
    qvBallots: new SvelteMap<string, SubmittedQvBallot>(),
  };
}

export const [getWorkspaceProjects, setWorkspaceProjects] = createContext<{
  projects: WorkspaceProjects;
  getOpinionReportTarget: NonNullable<ProjectsApi["getOpinionReportTarget"]>;
  readonly participantSession: ReturnType<typeof createParticipantSession>;
  readonly emailUpdateHistory: ReturnType<typeof createEmailUpdateHistory>;
  readonly participationHistory: ReturnType<
    typeof createParticipationHistory
  >["current"];
  openCreateProject: () => void;
  openProjectSettings: (target: ProjectSettingsTarget) => void;
}>();
