import { describe, expect, test } from "vitest";

import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
import { participantPreviewData } from "#lib/api/agora/mock/participant-preview.js";
import {
  sampleGatheringResponses,
  sampleGatheringSetup,
} from "#lib/api/agora/mock/sample-gathering-activity.js";
import { createSamplePrioritizationAnalysis } from "#lib/api/agora/mock/sample-prioritization-analysis.js";
import { participantProject } from "#lib/api/agora/participant-project.js";
import type {
  CreateProjectResult,
  ProjectConversationDraft,
  ProjectsApi,
  ProjectWorkspaceSnapshot,
} from "#lib/api/agora/projects.js";
import { initialConversationSettings } from "$logic/agora/conversation-settings.js";
import { workspaceProjectSchema } from "$logic/agora/project-creation.js";

import { createWorkspaceProjects } from "./workspace-projects.svelte.js";

const project = workspaceProjectSchema.parse({
  projectId: 1,
  projectSlug: "riverside",
  projectTitle: "Riverside",
  body: "",
  ownerOrganizationSlugs: ["civic-tomorrow"],
  ownerOrganizations: [
    {
      organizationSlug: "civic-tomorrow",
      name: "Civic Tomorrow",
      initials: "CT",
    },
  ],
  authentication: "guest",
  emailUpdates: "off",
  languageSettings: {
    targetLanguageCodes: [],
    dynamicTranslationEnabled: false,
  },
  contentLocalizations: [],
  createdAt: "2026-11-17T12:00:00.000Z",
});

const emptyWorkspace = { projects: [], drafts: [], conversations: [] };

function fixtureApi(overrides: Partial<ProjectsApi> = {}): ProjectsApi {
  return {
    loadWorkspace: () => Promise.resolve(emptyWorkspace),
    canDelete: () => false,
    deleteWorkspaceItem: () => Promise.resolve(undefined),
    saveConversationOrder: () => Promise.resolve({ status: "invalid" }),
    getCreationOptions: () =>
      Promise.resolve({
        defaultOwnerOrganizationSlug: project.ownerOrganizationSlugs.at(0),
        organizations: project.ownerOrganizations,
        publicOrganizations: project.ownerOrganizations,
      }),
    create: () => Promise.resolve({ success: true, project }),
    updateProjectSettings: (settings) =>
      Promise.resolve({ ...project, ...settings }),
    saveProjectSurvey: ({ survey }) => Promise.resolve({ ...project, survey }),
    setProjectDirectoryVisibility: ({ directoryVisibility }) =>
      Promise.resolve({ ...project, directoryVisibility }),
    createConversationDraft: () => Promise.resolve(undefined),
    duplicateConversationDraft: () => Promise.resolve(undefined),
    saveConversationDraftSettings: () => Promise.resolve(undefined),
    saveConversationDraftSetup: () => undefined,
    publishConversationDraft: () => Promise.resolve(undefined),
    updateCreatedConversation: () => Promise.resolve(undefined),
    ...overrides,
  };
}

describe("workspace-scoped projects", () => {
  test("Explore opens listed workspace content, never a saved preview or implicit administrative credits", async () => {
    const listed = { ...project, directoryVisibility: "listed" as const };
    const previewProject = {
      ...participantProject(listed),
      projectTitle: "Preview-only title",
    };
    const workspace = createWorkspaceProjects({ viewingDirectory: () => true });
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({
              ...emptyWorkspace,
              projects: [listed, { ...project, projectSlug: "not-listed" }],
            }),
        }),
        resetMock: undefined,
        participantPreview: {
          project: previewProject,
          conversations: [],
          sampleAnalysisIds: new Set(),
          analysis: undefined,
          importedHash: undefined,
        },
      }),
    );
    expect(
      workspace.exploreProjects.map(({ project }) => project.projectTitle),
    ).toEqual(["Riverside"]);
    expect(workspace.getParticipantProject(listed.projectSlug)).toMatchObject({
      projectTitle: "Riverside",
      credits: [],
    });
  });

  test("forwarding a participant preview cannot fill in responses or invitation content from the local workspace", async () => {
    const round: CreatedProjectConversation = {
      projectSlug: project.projectSlug,
      id: crypto.randomUUID(),
      createdAt: project.createdAt,
      status: "open",
      revision: 0,
      setup: sampleGatheringSetup,
      seedIds: ["seed"],
    };
    const invited = {
      ...round,
      id: crypto.randomUUID(),
      settings: { isIndexed: false },
    };
    const conversations = [round, invited];
    const received = participantPreviewData({
      project: participantProject(project),
      conversations,
      hasSampleAnalysis: () => false,
      gatheringResponses: () => sampleGatheringResponses.slice(0, 1),
    });
    const sent: (typeof received)[] = [];
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({
              ...emptyWorkspace,
              projects: [project],
              conversations,
              gatheringParticipantResponsesByConversationId: new Map([
                [round.id, sampleGatheringResponses],
              ]),
            }),
        }),
        resetMock: undefined,
        participantPreview: {
          ...received,
          sampleAnalysisIds: new Set(received.sampleAnalysisIds),
          analysis: undefined,
          importedHash: undefined,
        },
        previewLink(source) {
          sent.push(participantPreviewData(source));
          return { hash: "#preview", dispose: () => undefined };
        },
      }),
    );

    workspace.participantPreviewLink({
      source: "participant",
      projectSlug: project.projectSlug,
      conversationId: invited.id,
    });
    expect(sent).toEqual([received]);
  });

  test("a pending draft cannot be started twice or race a mock reset", async () => {
    const pending = Promise.withResolvers<ProjectConversationDraft>();
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({ createConversationDraft: () => pending.promise }),
        resetMock: () => emptyWorkspace,
      }),
    );
    const draft: ProjectConversationDraft = {
      projectSlug: "riverside",
      conversationType: "polis",
      id: "9d5ffc83-ab18-42ee-bc21-686f95af3550",
      createdAt: "2026-11-17T12:00:00.000Z",
    };
    const input = {
      projectSlug: draft.projectSlug,
      conversationType: draft.conversationType,
    };
    const submission = workspace.createConversationDraft(input);
    expect(workspace.isCreatingConversationDraft).toBe(true);
    expect(workspace.getActivityCount("riverside")).toBe(0);
    expect(workspace.reset()).toBe(false);
    await expect(
      workspace.createConversationDraft(input),
    ).resolves.toBeUndefined();
    pending.resolve(draft);
    await expect(submission).resolves.toBe(draft);
    expect(workspace.isCreatingConversationDraft).toBe(false);
    expect(workspace.getConversationDrafts("riverside")).toEqual([draft]);
    expect(workspace.getConversationDrafts("another-project")).toEqual([]);
    expect(workspace.getActivityCount("riverside")).toBe(1);
    expect(workspace.getConversationOrder("riverside")).toEqual({
      ids: [draft.id],
      revision: 1,
    });
    expect(workspace.getActivityCount("another-project")).toBe(0);
    expect(workspace.reset()).toBe(true);
    expect(workspace.getActivityCount("riverside")).toBe(0);
    expect(workspace.getConversationOrder("riverside")).toEqual({
      ids: [],
      revision: 0,
    });
  });

  test("publishing without changing the source preserves the card's historical position and revision", async () => {
    const { projectSlug, createdAt } = project;
    const draft: ProjectConversationDraft = {
      projectSlug,
      createdAt,
      conversationType: "polis",
      id: crypto.randomUUID(),
    };
    const created: CreatedProjectConversation = {
      projectSlug,
      createdAt,
      id: draft.id,
      status: "open",
      revision: 0,
      seedIds: [],
      setup: {
        conversationType: "polis",
        title: "Mapping",
        description: "",
        display: "feed",
        allowNewOpinions: true,
        seedOpinions: [],
      },
    };
    const existing = { ...created, id: crypto.randomUUID() };
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({
              projects: [project],
              conversations: [existing],
              drafts: [draft],
            }),
          publishConversationDraft: () => Promise.resolve(created),
        }),
        resetMock: undefined,
      }),
    );
    await workspace.publishConversationDraft({
      projectSlug,
      draftId: draft.id,
      setup: created.setup,
    });
    expect(workspace.getConversationOrder(projectSlug)).toEqual({
      revision: 0,
      ids: [existing.id, draft.id],
    });
    expect(
      workspace
        .getLinkedConversationSources(projectSlug)
        .map(({ id, status }) => [id, status]),
    ).toEqual([
      [existing.id, "open"],
      [draft.id, "open"],
    ]);
  });

  test("a pending link edit excludes competing setup and order saves, then invalidates the previous revision", async () => {
    const { projectSlug, createdAt } = project;
    const target: ProjectConversationDraft = {
      projectSlug,
      createdAt,
      conversationType: "polis",
      id: crypto.randomUUID(),
    };
    const source: ProjectConversationDraft = {
      ...target,
      conversationType: "gathering",
      id: crypto.randomUUID(),
    };
    const editorSettings = {
      ...initialConversationSettings({ kind: "polis", title: "Mapping" }),
      linkedConversation: {
        sourceId: source.id,
        selection: "all",
        selectedIds: [],
        reviews: [],
        closeSourceOnPublish: false,
      },
    } satisfies NonNullable<ProjectConversationDraft["editorSettings"]>;
    const pending = Promise.withResolvers<ProjectConversationDraft>();
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({
              ...emptyWorkspace,
              projects: [project],
              drafts: [target, source],
            }),
          saveConversationDraftSettings: () => pending.promise,
          saveConversationDraftSetup: () => target,
        }),
        resetMock: () => emptyWorkspace,
      }),
    );
    const previous = {
      projectSlug,
      ids: [target.id, source.id],
      expectedRevision: 0,
    };
    const settings = { projectSlug, draftId: target.id, editorSettings };
    const unlink = {
      projectSlug,
      draftId: target.id,
      change: {
        kind: "link",
        linkedConversation: undefined,
        participation: editorSettings.participation,
      },
    } satisfies Parameters<ProjectsApi["saveConversationDraftSetup"]>[0];
    const linking = workspace.saveConversationDraftSettings(settings);
    expect(workspace.saveConversationDraftSetup(unlink)).toBe(false);
    await expect(workspace.saveConversationOrder(previous)).resolves.toBe(
      "failed",
    );
    pending.resolve({ ...target, editorSettings });
    await linking;
    const ids = [source.id, target.id];
    expect(workspace.getConversationOrder(projectSlug)).toEqual({
      ids,
      revision: 1,
    });
    await expect(workspace.saveConversationOrder(previous)).resolves.toBe(
      "conflict",
    );
    expect(workspace.saveConversationDraftSetup(unlink)).toBe(true);
    expect(workspace.getConversationOrder(projectSlug)).toEqual({
      ids,
      revision: 2,
    });
  });

  test("a conflict reload refreshes membership and links without racing another write or reset", async () => {
    const { projectSlug, createdAt } = project;
    const source: ProjectConversationDraft = {
      projectSlug,
      createdAt,
      conversationType: "gathering",
      id: crypto.randomUUID(),
    };
    const target: ProjectConversationDraft = {
      ...source,
      id: crypto.randomUUID(),
      conversationType: "polis",
      editorSettings: {
        ...initialConversationSettings({ kind: "polis", title: "Mapping" }),
        linkedConversation: {
          sourceId: source.id,
          selection: "all",
          selectedIds: [],
          reviews: [],
          closeSourceOnPublish: false,
        },
      },
    };
    const other = { ...source, id: crypto.randomUUID() };
    const before = {
      projects: [project],
      drafts: [source, other],
      conversations: [],
    };
    const confirmed = { revision: 2, ids: [source.id, target.id, other.id] };
    const pending = Promise.withResolvers<ProjectWorkspaceSnapshot>();
    let firstLoad = true;
    const workspace = createWorkspaceProjects();
    const input = {
      projectSlug,
      expectedRevision: 0,
      ids: [other.id, source.id],
    };
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () => {
            if (!firstLoad) return pending.promise;
            firstLoad = false;
            return Promise.resolve(before);
          },
          saveConversationOrder: ({ expectedRevision, ids }) =>
            Promise.resolve(
              expectedRevision === 0
                ? { status: "conflict" }
                : { status: "saved", order: { ids: [...ids], revision: 3 } },
            ),
          createConversationDraft: () => Promise.resolve(target),
        }),
        resetMock: () => emptyWorkspace,
      }),
    );
    await expect(workspace.saveConversationOrder(input)).resolves.toBe(
      "conflict",
    );
    const reload = workspace.reloadConversationOrder(projectSlug);
    expect(workspace.reset()).toBe(false);
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    await expect(workspace.status.api.create(project)).rejects.toThrow();
    await expect(
      workspace.createConversationDraft({
        projectSlug,
        conversationType: "polis",
      }),
    ).resolves.toBeUndefined();
    await expect(workspace.saveConversationOrder(input)).resolves.toBe(
      "failed",
    );
    pending.resolve({
      ...before,
      drafts: [other, target, source],
      conversationOrders: { [projectSlug]: confirmed },
    });
    await expect(reload).resolves.toBe(true);
    expect(
      workspace
        .getLinkedConversationSources(projectSlug)
        .map(({ id, linkedConversation }) => [
          id,
          linkedConversation?.sourceId,
        ]),
    ).toEqual([
      [source.id, undefined],
      [target.id, source.id],
      [other.id, undefined],
    ]);
    expect(workspace.getConversationOrder(projectSlug)).toEqual(confirmed);
    const ids = [other.id, source.id, target.id];
    await expect(
      workspace.saveConversationOrder({ ...input, ids, expectedRevision: 2 }),
    ).resolves.toBe("saved");
    expect(workspace.getConversationOrder(projectSlug)).toEqual({
      revision: 3,
      ids,
    });
  });

  test("does not start browser initialization during SSR construction", () => {
    const workspace = createWorkspaceProjects();
    expect(workspace.status.kind).toBe("idle");
    expect(workspace.projects).toEqual([]);
    expect(workspace.canReset).toBe(false);
  });

  test("directory visibility replaces the project without racing settings edits or a mock reset", async () => {
    const pending = Promise.withResolvers<typeof project>();
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({ ...emptyWorkspace, projects: [project] }),
          setProjectDirectoryVisibility: () => pending.promise,
        }),
        resetMock: () => emptyWorkspace,
      }),
    );
    const originalProjects = workspace.projects;
    const submission = workspace.setProjectDirectoryVisibility({
      projectSlug: project.projectSlug,
      directoryVisibility: "listed",
    });
    expect(workspace.isUpdatingProject).toBe(true);
    expect(workspace.reset()).toBe(false);
    await expect(workspace.updateProject(project)).resolves.toBeUndefined();
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    await expect(workspace.status.api.create(project)).rejects.toThrow();

    const listedProject = {
      ...project,
      directoryVisibility: "listed",
    } satisfies typeof project;
    pending.resolve(listedProject);
    await expect(submission).resolves.toBe(listedProject);
    expect(workspace.projects).toEqual([listedProject]);
    expect(originalProjects).toEqual([project]);
    expect(workspace.isUpdatingProject).toBe(false);
    expect(workspace.canReset).toBe(true);
  });

  test("successful creation seeds the list without a follow-up API read", async () => {
    let reads = 0;
    const api = fixtureApi({
      loadWorkspace: () => {
        reads++;
        return Promise.resolve(emptyWorkspace);
      },
    });
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({ api, resetMock: undefined }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    await workspace.status.api.create(project);
    expect(workspace.projects).toEqual([project]);
    expect(reads).toBe(1);
  });

  test("the ready client exposes creation, report targets and preview reads but no raw workspace mutations", async () => {
    const workspace = createWorkspaceProjects();
    const api = fixtureApi({
      getComparisonReportTarget: () => ({ kind: "demo" }),
      getOpinionReportTarget: () => ({ kind: "demo" }),
      previewPrioritizationAnalysis: createSamplePrioritizationAnalysis,
    });
    await workspace.initialize(() =>
      Promise.resolve({ api, resetMock: undefined }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    const client = workspace.status.api;
    expect(Object.keys(client).sort()).toEqual([
      "create",
      "getComparisonReportTarget",
      "getCreationOptions",
      "getOpinionReportTarget",
      "previewPrioritizationAnalysis",
    ]);
    await expect(client.getCreationOptions()).resolves.toEqual(
      await api.getCreationOptions(),
    );
    expect(
      client.getComparisonReportTarget?.({
        conversationId: "demo",
        itemId: "item",
      }),
    ).toEqual({ kind: "demo" });
    expect(
      client.getOpinionReportTarget?.({
        conversationId: "demo",
        opinionId: "opinion",
      }),
    ).toEqual({ kind: "demo" });
    expect(
      client.previewPrioritizationAnalysis?.({
        method: "qv",
        items: [],
        audience: "facilitator",
        conversation: undefined,
        allowOpposition: true,
      }),
    ).toMatchObject({ method: "qv", allowOpposition: true });
  });

  test("refuses resetting a real provider without the mock capability", async () => {
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({ ...emptyWorkspace, projects: [project] }),
        }),
        resetMock: undefined,
      }),
    );
    expect(workspace.canReset).toBe(false);
    expect(workspace.reset()).toBe(false);
    expect(workspace.projects).toEqual([project]);
  });

  test("keeps reset available after corrupt data fails initialization", async () => {
    let corrupted = true;
    const api = fixtureApi({
      loadWorkspace: () =>
        corrupted
          ? Promise.reject(new Error("Invalid stored data"))
          : Promise.resolve(emptyWorkspace),
    });
    const runtime = {
      api,
      resetMock: () => {
        corrupted = false;
        return emptyWorkspace;
      },
    };
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() => Promise.resolve(runtime));
    expect(workspace.status.kind).toBe("error");
    expect(workspace.canReset).toBe(true);
    expect(workspace.reset()).toBe(true);
    await workspace.initialize(() => Promise.resolve(runtime));
    expect(workspace.status.kind).toBe("ready");
    expect(workspace.projects).toEqual([]);
  });

  test("a failed provider retry cannot reset storage through the previous provider", async () => {
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () => Promise.reject(new Error("Invalid stored data")),
        }),
        resetMock: () => emptyWorkspace,
      }),
    );
    expect(workspace.canReset).toBe(true);
    await workspace.initialize(() =>
      Promise.reject(new Error("Provider unavailable")),
    );
    expect(workspace.reset()).toBe(false);
    expect(workspace.hasMockControls).toBe(false);
  });

  test("failed mutations never populate the sidebar/list", async () => {
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          create: () => Promise.reject(new Error("Unavailable")),
        }),
        resetMock: undefined,
      }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    await expect(workspace.status.api.create(project)).rejects.toThrow();
    expect(workspace.projects).toEqual([]);
  });

  test("state is isolated between workspace instances", async () => {
    const first = createWorkspaceProjects();
    const second = createWorkspaceProjects();
    const runtime = { api: fixtureApi(), resetMock: undefined };
    await first.initialize(() => Promise.resolve(runtime));
    if (first.status.kind !== "ready") throw new Error("Expected ready state");
    await first.status.api.create(project);
    expect(first.projects).toEqual([project]);
    expect(second.projects).toEqual([]);
  });

  test("reset waits for pending creation and immediately applies its returned snapshot", async () => {
    const pending = Promise.withResolvers<CreateProjectResult>();
    const defaultProject = {
      ...project,
      projectId: 2,
      projectSlug: "default-project",
      projectTitle: "Default project",
    };
    const defaultDraft: ProjectConversationDraft = {
      projectSlug: defaultProject.projectSlug,
      conversationType: "polis",
      id: "9d5ffc83-ab18-42ee-bc21-686f95af3550",
      createdAt: defaultProject.createdAt,
    };
    let resets = 0;
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({ create: () => pending.promise }),
        resetMock: () => {
          resets++;
          return {
            ...emptyWorkspace,
            projects: [defaultProject],
            drafts: [defaultDraft],
          };
        },
      }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    const previousClient = workspace.status.api;
    const mutation = previousClient.create(project);
    await expect(workspace.updateProject(project)).resolves.toBeUndefined();
    expect(workspace.hasMockControls).toBe(true);
    expect(workspace.canReset).toBe(false);
    expect(workspace.reset()).toBe(false);
    expect(resets).toBe(0);
    pending.resolve({ success: true, project });
    await mutation;
    expect(workspace.canReset).toBe(true);
    expect(workspace.reset()).toBe(true);
    await expect(previousClient.create(project)).rejects.toThrow();
    expect(workspace.projects).toEqual([defaultProject]);
    expect(workspace.getConversationDrafts(defaultProject.projectSlug)).toEqual(
      [defaultDraft],
    );
    expect(resets).toBe(1);
    await expect(workspace.status.api.create(project)).resolves.toEqual({
      success: true,
      project,
    });
  });

  test("a rejected pending creation restores the reset capability", async () => {
    const pending = Promise.withResolvers<CreateProjectResult>();
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({ create: () => pending.promise }),
        resetMock: () => emptyWorkspace,
      }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    const mutation = workspace.status.api.create(project);
    const rejected = expect(mutation).rejects.toThrow("Unavailable");
    expect(workspace.hasMockControls).toBe(true);
    expect(workspace.canReset).toBe(false);
    pending.reject(new Error("Unavailable"));
    await rejected;
    expect(workspace.canReset).toBe(true);
    expect(workspace.projects).toEqual([]);
  });

  test("idempotent creation responses update, rather than duplicate, keyed entries", async () => {
    const workspace = createWorkspaceProjects();
    await workspace.initialize(() =>
      Promise.resolve({
        api: fixtureApi({
          loadWorkspace: () =>
            Promise.resolve({ ...emptyWorkspace, projects: [project] }),
          create: () =>
            Promise.resolve({
              success: true,
              project: { ...project, projectTitle: "Updated title" },
            }),
        }),
        resetMock: undefined,
      }),
    );
    if (workspace.status.kind !== "ready")
      throw new Error("Expected ready state");
    await workspace.status.api.create(project);
    expect(workspace.projects).toHaveLength(1);
    expect(workspace.projects.at(0)?.projectTitle).toBe("Updated title");
  });
});
