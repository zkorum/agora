import { describe, expect, test } from "vitest";
import { z } from "zod";

import {
  canApplyPublishedSetup,
  type ConversationSetup,
  conversationSetupSchema,
  type CreatedProjectConversation,
  type UpdateCreatedConversationInput,
  updateCreatedConversationSchema,
} from "#lib/api/agora/conversation-setup.js";
import { editorSettingsFromConversation } from "#lib/api/agora/draft-authoring.js";
import type {
  ConversationEditorSettings,
  ConversationSettings,
  ResultInputMode,
} from "$logic/agora/conversation-settings.js";
import {
  nextLinkedConversationSuggestions,
  pendingMappingResponseIds,
  selectLinkedConversation,
} from "$logic/agora/linked-conversation.js";
import type { RankingConfig } from "$logic/agora/plural-voting.js";
import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
import { createProjectInputSchema } from "$logic/agora/project-creation.js";

import type { ProjectSurveyQuestion } from "../../../../../../shared/src/projectSurvey.js";
import { projectLinkedConversationSources } from "../linked-conversation-sources.js";
import {
  type ConversationExportInput,
  projectActivityStatusCounts,
} from "../projects.js";
import { createOrganizationWorkspace } from "./organization-workspace.svelte.js";
import { createMockProjectsApi, mockProjectsStorageKey } from "./projects.js";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

const input = createProjectInputSchema.parse({
  projectSlug: "riverside",
  projectTitle: "A Greener Riverside",
  body: "A community-led project.",
  ownerOrganizationSlugs: ["civic-tomorrow"],
  authentication: "guest",
  emailUpdates: "off",
  languageSettings: {
    targetLanguageCodes: [],
    dynamicTranslationEnabled: false,
  },
  contentLocalizations: [],
});

function mappingExportFixture() {
  const storage = memoryStorage();
  const { api, reset } = createMockProjectsApi({
    storage,
    personalWorkspace: { organizationName: "Example", projectTitle: "Project" },
  });
  const conversation = reset().conversations.find(
    (row) => row.setup.conversationType === "polis",
  );
  if (!conversation) throw new Error("Missing fixture Mapping activity");
  function getExports(input: ConversationExportInput) {
    const source = api.getConversationExports?.(input);
    if (!source) throw new Error("Missing fixture export source");
    return source;
  }
  return {
    api,
    reset,
    storage,
    getExports,
    workspace: {
      source: "workspace",
      conversationId: conversation.id,
    } as const,
    preview: { source: "preview", conversation, analysis: undefined } as const,
  };
}

describe("disposable projects API", () => {
  test("deletion respects the confirmed project and state, and starter content stays deleted after reload", async ({
    onTestFinished,
  }) => {
    const owner = createOrganizationWorkspace();
    onTestFinished(() => {
      owner.dispose();
    });
    const options = {
      storage: memoryStorage(),
      readOrganizations: () => owner,
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Garden",
      },
    };
    const { api } = createMockProjectsApi(options);
    const {
      conversations,
      projects: [starter],
    } = await api.loadWorkspace();
    const mapping = conversations.find(
      (row) => row.setup.conversationType === "polis",
    );
    if (!mapping) throw new Error("Missing starter Mapping");
    const { projectSlug } = mapping;
    const other = await api.create(input);
    const linked = await api.createConversationDraft({
      projectSlug,
      conversationType: "prioritizing",
      sourceId: mapping.id,
    });
    if (!other.success || !linked)
      throw new Error("Missing project or linked draft");
    const target = {
      kind: "conversation",
      conversationId: mapping.id,
      expectedStatus: mapping.status,
    } as const;
    expect(
      await api.deleteWorkspaceItem({
        ...target,
        projectSlug: other.project.projectSlug,
      }),
    ).toBeUndefined();
    expect(
      await api.deleteWorkspaceItem({
        ...target,
        projectSlug,
        expectedStatus: "draft",
      }),
    ).toBeUndefined();
    await api.deleteWorkspaceItem({ ...target, projectSlug });
    const reopened = createMockProjectsApi(options).api;
    const snapshot = await reopened.loadWorkspace();
    expect(snapshot.conversations).toEqual(
      conversations.filter((row) => row.id !== mapping.id),
    );
    expect(snapshot.drafts).toContainEqual(linked);
    expect(snapshot.conversationOrders?.[projectSlug].ids).not.toContain(
      mapping.id,
    );
    expect(
      snapshot.polisAnalysisByConversationId?.[mapping.id],
    ).toBeUndefined();
    const deleteProject = {
      kind: "project",
      projectSlug,
      expectedOwnerOrganizationSlugs: starter.ownerOrganizationSlugs,
      expectedActivityCounts: projectActivityStatusCounts({
        ...snapshot,
        projectSlug,
      }),
    } as const;
    expect(
      await reopened.deleteWorkspaceItem({
        ...deleteProject,
        expectedOwnerOrganizationSlugs: other.project.ownerOrganizationSlugs,
      }),
    ).toBeUndefined();
    expect(
      await reopened.deleteWorkspaceItem({
        ...deleteProject,
        expectedActivityCounts: {
          ...deleteProject.expectedActivityCounts,
          drafts: 0,
        },
      }),
    ).toBeUndefined();
    await reopened.deleteWorkspaceItem(deleteProject);
    expect(await reopened.loadWorkspace()).toMatchObject({
      projects: [other.project],
      conversations: [],
      drafts: [],
    });
  });

  test("a new project cannot inherit a deleted project's identity or history URL", async ({
    onTestFinished,
  }) => {
    const owner = createOrganizationWorkspace();
    onTestFinished(() => {
      owner.dispose();
    });
    const options = {
      storage: memoryStorage(),
      readOrganizations: () => owner,
    };
    const { api } = createMockProjectsApi(options);
    const original = await api.create(input);
    if (!original.success) throw new Error("Missing project");
    const { projectSlug, projectId, ownerOrganizationSlugs } = original.project;
    await api.deleteWorkspaceItem({
      kind: "project",
      projectSlug,
      expectedOwnerOrganizationSlugs: ownerOrganizationSlugs,
      expectedActivityCounts: { open: 0, closed: 0, drafts: 0 },
    });
    const reopened = createMockProjectsApi(options).api;
    expect(await reopened.create(input)).toEqual({
      success: false,
      reason: "project_slug_already_exists",
    });
    const fresh = await reopened.create({
      ...input,
      projectSlug: "new-project",
    });
    if (!fresh.success) throw new Error("Missing new project");
    expect(fresh.project.projectId).toBeGreaterThan(projectId);
  });

  test("signing out while deletion is pending leaves the project intact", async ({
    onTestFinished,
  }) => {
    const owner = createOrganizationWorkspace();
    onTestFinished(() => {
      owner.dispose();
    });
    let signedIn = true;
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      readOrganizations: () => (signedIn ? owner : undefined),
      delayMs: 1,
    });
    const created = await api.create(input);
    if (!created.success) throw new Error("Missing project");
    const deletion = api.deleteWorkspaceItem({
      kind: "project",
      projectSlug: created.project.projectSlug,
      expectedOwnerOrganizationSlugs: created.project.ownerOrganizationSlugs,
      expectedActivityCounts: { open: 0, closed: 0, drafts: 0 },
    });
    signedIn = false;
    expect(await deletion).toBeUndefined();
    expect((await api.loadWorkspace()).projects).toContainEqual(
      created.project,
    );
  });

  test("managers cannot delete an owned project or one of its drafts", async () => {
    const owner = createOrganizationWorkspace();
    try {
      const { api } = createMockProjectsApi({
        storage: memoryStorage(),
        readOrganizations: () => owner,
      });
      const managed = await api.create({
        ...input,
        ownerOrganizationSlugs: ["riverside-trust"],
      });
      if (!managed.success) throw new Error("Missing manager-owned project");
      const { projectSlug } = managed.project;
      const draft = await api.createConversationDraft({
        projectSlug,
        conversationType: "gathering",
      });
      if (!draft) throw new Error("Missing draft");
      for (const target of [
        {
          kind: "project",
          projectSlug,
          expectedOwnerOrganizationSlugs:
            managed.project.ownerOrganizationSlugs,
          expectedActivityCounts: { open: 0, closed: 0, drafts: 1 },
        },
        {
          kind: "conversation",
          projectSlug,
          conversationId: draft.id,
          expectedStatus: "draft",
        },
      ] as const) {
        expect(
          api.canDelete({ project: managed.project, kind: target.kind }),
        ).toBe(false);
        expect(await api.deleteWorkspaceItem(target)).toBeUndefined();
      }
      expect(await api.loadWorkspace()).toMatchObject({
        projects: [managed.project],
        drafts: [draft],
      });
    } finally {
      owner.dispose();
    }
  });

  test("legacy versions of one question load together but cannot be written back in one ranking", async () => {
    const storage = memoryStorage();
    const options = {
      storage,
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Garden",
      },
    };
    const { conversations } = createMockProjectsApi(options).reset();
    const qv = conversations.find((row) => row.sampleQvCapture);
    if (!qv || !("seedStatements" in qv.setup))
      throw new Error("Missing QV fixture");
    const setup = qv.setup;
    const option = setup.rankingConfig?.options[0];
    const question = option?.sources[0];
    if (!option || question?.kind !== "activitySurvey")
      throw new Error("Missing activity question");
    const configWith = (sources: typeof option.sources): RankingConfig => ({
      enabled: true,
      defaultOptionId: option.id,
      options: [{ ...option, sources }],
    });
    const legacy = configWith([
      question,
      { ...question, version: question.version + 1 },
    ]);
    const record = storage.getItem(mockProjectsStorageKey);
    if (!record) throw new Error("Missing mock storage");
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        ...z.looseObject({}).parse(JSON.parse(record)),
        conversations: conversations.map((row) =>
          row.id === qv.id
            ? { ...qv, setup: { ...setup, rankingConfig: legacy } }
            : row,
        ),
      }),
    );
    const { api } = createMockProjectsApi(options);
    const loaded = (await api.loadWorkspace()).conversations.find(
      (row) => row.id === qv.id,
    );
    expect(loaded?.setup).toMatchObject({ rankingConfig: legacy });
    const save = (rankingConfig: RankingConfig) =>
      api.updateCreatedConversation({
        conversationId: qv.id,
        projectSlug: qv.projectSlug,
        expectedRevision: qv.revision,
        change: {
          kind: "setup",
          seedIds: qv.seedIds,
          setup: { ...setup, rankingConfig },
        },
      });
    expect(await save(legacy)).toBeUndefined();
    const repaired = configWith([question]);
    expect((await save(repaired))?.setup).toMatchObject({
      rankingConfig: repaired,
    });
  });
  test("a closed group ranking can combine local sources but cannot adopt another project's Mapping", async () => {
    const { api, reset } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Garden",
      },
    });
    const snapshot = reset();
    const qv = snapshot.conversations.find((row) => row.sampleQvCapture);
    const mapping = snapshot.conversations.find(
      (row) => row.setup.conversationType === "polis",
    );
    const question = qv?.settings?.activitySurvey?.questions[0];
    if (!qv || !mapping || !question || !("seedStatements" in qv.setup))
      throw new Error("Missing QV fixture");
    const other = await api.create({
      ...input,
      projectSlug: "another-project",
    });
    if (!other.success) throw new Error("Missing second project");
    const foreign = await api.createConversationDraft({
      projectSlug: other.project.projectSlug,
      conversationType: "polis",
    });
    if (!foreign) throw new Error("Missing other project's Mapping");
    const original = qv.setup;
    const optionId = crypto.randomUUID();
    const update = ({
      mappingId,
      others = [],
    }: {
      mappingId: string;
      others?: RankingConfig["options"];
    }) =>
      api.updateCreatedConversation({
        conversationId: qv.id,
        projectSlug: qv.projectSlug,
        expectedRevision: qv.revision,
        change: {
          kind: "setup",
          seedIds: qv.seedIds,
          setup: {
            ...original,
            rankingConfig: {
              enabled: true,
              defaultOptionId: optionId,
              options: [
                {
                  id: optionId,
                  label: "Combined",
                  sources: [
                    {
                      kind: "activitySurvey",
                      questionId: question.id,
                      version: question.semanticVersion ?? 1,
                    },
                    { kind: "mapping", conversationId: mappingId },
                  ],
                },
                ...others,
              ],
            },
          },
        },
      });
    expect(await update({ mappingId: foreign.id })).toBeUndefined();
    const mappingSource = {
      kind: "mapping" as const,
      conversationId: mapping.id,
    };
    const otherOption = { id: crypto.randomUUID(), label: "Second ranking" };
    const mappingQuestion = mapping.settings?.activitySurvey?.questions[0];
    if (!mappingQuestion) throw new Error("Missing Mapping survey");
    // Sharing a project or using its opinion groups does not link its survey.
    expect(
      await update({
        mappingId: mapping.id,
        others: [
          {
            ...otherOption,
            sources: [
              {
                kind: "linkedMappingSurvey",
                conversationId: mapping.id,
                questionId: mappingQuestion.id,
                version: 1,
              },
            ],
          },
        ],
      }),
    ).toBeUndefined();
    expect(
      await update({
        mappingId: mapping.id,
        others: [
          {
            ...otherOption,
            sources: [
              mappingSource,
              { kind: "activitySurvey", questionId: question.id, version: 1 },
            ],
          },
        ],
      }),
    ).toBeUndefined();
    expect(
      await update({
        mappingId: mapping.id,
        others: [{ ...otherOption, sources: [mappingSource] }],
      }),
    ).toMatchObject({
      status: "closed",
      seedIds: qv.seedIds,
      setup: {
        rankingConfig: { defaultOptionId: optionId },
        allowOpposition: original.allowOpposition,
        seedStatements: original.seedStatements,
      },
    });
  });
  test("duplicating an amendment draft detaches the source and remaps its saved organizer answers to the inherited format", async () => {
    const storage = memoryStorage();
    const { api, reset } = createMockProjectsApi({
      storage,
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const parent = reset().conversations.find(
      (row) => row.setup.conversationType === "gathering",
    );
    if (parent?.setup.conversationType !== "gathering")
      throw new Error("Missing Gathering fixture");
    const { projectSlug } = parent;
    const source = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
      sourceId: parent.id,
    });
    if (!source) throw new Error("Missing amendment draft");
    const field = parent.setup.responseFormat[0];
    api.saveConversationDraftSetup({
      projectSlug,
      draftId: source.id,
      change: {
        kind: "content",
        authoringContent: {
          format: [],
          statements: [],
          responses: [
            {
              id: "manual",
              answers: [{ fieldId: field.fieldId, value: "Organizer input" }],
            },
          ],
        },
      },
    });
    const target = {
      projectSlug,
      conversationId: source.id,
      displayLanguage: "en",
    } as const;
    await expect(
      api.duplicateConversationDraft({ ...target, projectSlug: "elsewhere" }),
    ).resolves.toBeUndefined();
    const copy = await api.duplicateConversationDraft(target);
    if (!copy?.authoringContent) throw new Error("Missing duplicate");
    expect(copy.editorSettings?.title).toBe("Untitled activity (Copy)");
    expect(copy.editorSettings?.linkedConversation).toBeUndefined();
    expect(copy.editorSettings?.participation).toMatchObject({
      kind: "gathering",
      gatheringMode: "new",
      allowNewResponses: true,
    });
    const { format, responses } = copy.authoringContent;
    expect(format.map((f) => f.label)).toEqual(
      parent.setup.responseFormat.map((f) => f.label),
    );
    expect(format[0].fieldId).not.toBe(field.fieldId);
    expect(responses).toHaveLength(1);
    expect(responses[0].id).not.toBe("manual");
    expect(responses[0].answers).toEqual([
      { fieldId: format[0].fieldId, value: "Organizer input" },
    ]);
    const restored = await createMockProjectsApi({
      storage,
    }).api.loadWorkspace();
    expect(
      restored.drafts.find((row) => row.id === source.id)?.editorSettings
        ?.linkedConversation?.sourceId,
    ).toBe(parent.id);
    expect(restored.drafts.find((row) => row.id === copy.id)).toEqual(copy);
  });

  test("published copies keep organizer seed content and survey wording, not responses, tallies, or statement and survey identities", async () => {
    const { api, reset } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const source = reset();
    const gathering = source.conversations.find(
      (row) => row.setup.conversationType === "gathering",
    );
    const qv = source.conversations.find(
      (row) => "seedStatements" in row.setup,
    );
    if (
      gathering?.setup.conversationType !== "gathering" ||
      !qv ||
      !("seedStatements" in qv.setup)
    )
      throw new Error("Missing published fixtures");
    const duplicate = (row: CreatedProjectConversation) =>
      api.duplicateConversationDraft({
        projectSlug: row.projectSlug,
        conversationId: row.id,
        displayLanguage: "en",
      });
    const copy = await duplicate(gathering);
    if (!copy) throw new Error("Missing Gathering copy");
    expect(
      source.gatheringParticipantResponsesByConversationId?.get(gathering.id)
        ?.length,
    ).toBeGreaterThan(0);
    expect(
      copy.authoringContent?.responses.map((row) =>
        row.answers.map((answer) => answer.value),
      ),
    ).toEqual(
      gathering.setup.seedGatheringResponses.map((row) =>
        row.map((answer) => answer.value),
      ),
    );
    const ranking = await duplicate(qv);
    const question =
      ranking?.editorSettings?.settings?.activitySurvey?.questions[0];
    const original = qv.settings?.activitySurvey?.questions[0];
    if (!ranking?.authoringContent || !question || !original)
      throw new Error("Missing copied survey or ballot");
    expect(question.prompt).toBe(original.prompt);
    expect(question.id).not.toBe(original.id);
    expect(question.options.map((o) => o.label)).toEqual(
      original.options.map((o) => o.label),
    );
    const originalIds = new Set([
      ...original.options.map((o) => o.id),
      ...qv.seedIds,
    ]);
    expect(
      [...ranking.authoringContent.statements, ...question.options].every(
        (row) => !originalIds.has(row.id),
      ),
    ).toBe(true);
    expect(ranking.editorSettings?.participation).toMatchObject({
      kind: "prioritizing",
      method: "qv",
      allowOpposition: qv.setup.allowOpposition,
    });
    expect(
      ranking.authoringContent.statements.map((row) => row.content),
    ).toEqual(qv.setup.seedStatements.map((row) => row.content));
    const workspace = await api.loadWorkspace();
    expect(workspace.conversations).toEqual(source.conversations);
    expect(workspace.drafts.map((row) => row.id)).toContain(ranking.id);
    expect(
      workspace.gatheringParticipantResponsesByConversationId?.has(copy.id),
    ).toBe(false);
  });

  test("a workspace export is visible to the requesting account, not to other accounts or shared previews", async () => {
    const { getExports, workspace, preview } = mappingExportFixture();
    const requester = { userId: crypto.randomUUID() };
    const request = await getExports({ target: workspace, requester }).request({
      format: "xlsx",
      includeVotes: false,
    });
    if (!request.success || request.status !== "queued")
      throw new Error("Expected a queued export");
    for (const other of [
      getExports({
        target: workspace,
        requester: { userId: crypto.randomUUID() },
      }),
      getExports({ target: preview, requester }),
    ]) {
      expect(await other.history()).toEqual([]);
      await expect(other.status(request.exportSlugId)).rejects.toThrow();
    }
    expect(
      await getExports({
        target: workspace,
        requester: { ...requester },
      }).history(),
    ).toHaveLength(1);
  });

  test("shared preview exports follow the requester session and are cleared on reset", async () => {
    const { getExports, reset, workspace, preview } = mappingExportFixture();
    const requester = { userId: crypto.randomUUID() };
    const signedInPreview = getExports({ target: preview, requester });
    await signedInPreview.request({ format: "parquet", includeVotes: false });
    expect(
      await getExports({
        target: preview,
        requester: { ...requester },
      }).history(),
    ).toHaveLength(1);

    const visitor = { userId: undefined };
    const sample = getExports({ target: preview, requester: visitor });
    await sample.request({ format: "xlsx", includeVotes: false });
    expect(
      await getExports({ target: preview, requester: visitor }).history(),
    ).toHaveLength(1);
    expect(
      await getExports({
        target: preview,
        requester: { userId: undefined },
      }).history(),
    ).toEqual([]);
    expect(
      await getExports({ target: workspace, requester: visitor }).history(),
    ).toEqual([]);
    reset();
    expect(await sample.history()).toEqual([]);
    expect(await signedInPreview.history()).toEqual([]);
  });

  test("a shared preview with no statements cannot export a same-ID workspace activity", async () => {
    const { getExports, preview } = mappingExportFixture();
    const { conversation } = preview;
    if (conversation.setup.conversationType !== "polis")
      throw new Error("Expected Mapping");
    const requester = { userId: crypto.randomUUID() };
    const options = { format: "xlsx", includeVotes: false } as const;
    await getExports({ target: preview, requester }).request(options);
    const emptyPreview = getExports({
      target: {
        ...preview,
        conversation: {
          ...conversation,
          setup: { ...conversation.setup, seedOpinions: [] },
        },
      },
      requester,
    });
    expect(await emptyPreview.history()).toEqual([]);
    expect(await emptyPreview.request(options)).toEqual({
      success: false,
      reason: "no_opinions",
    });
  });

  test("a legacy workspace loads without assigning its old exports to a requester", async () => {
    const {
      api,
      storage,
      getExports,
      workspace: target,
    } = mappingExportFixture();
    const saved = storage.getItem(mockProjectsStorageKey);
    if (!saved) throw new Error("Missing stored workspace");
    const workspace = z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(saved));
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        ...workspace,
        conversationExports: {
          [target.conversationId]: [{ files: [{ csv: "legacy" }] }],
        },
      }),
    );

    const loaded = await api.loadWorkspace();
    expect(
      loaded.conversations.some(({ id }) => id === target.conversationId),
    ).toBe(true);
    const source = getExports({
      requester: { userId: crypto.randomUUID() },
      target,
    });
    expect(await source.history()).toEqual([]);
  });

  test("result input preferences survive reload and reclose without rewriting earlier report frames", async () => {
    const options = {
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    };
    const { api } = createMockProjectsApi(options);
    const original = await api.loadWorkspace();
    const history = structuredClone(original.polisAnalysisByConversationId);
    for (const activity of original.conversations) {
      if (activity.setup.conversationType === "gathering") continue;
      const target = {
        projectSlug: activity.projectSlug,
        conversationId: activity.id,
      };
      const update = async ({
        row,
        change,
      }: {
        row: CreatedProjectConversation;
        change: Parameters<typeof api.updateCreatedConversation>[0]["change"];
      }) => {
        const next = await api.updateCreatedConversation({
          ...target,
          expectedRevision: row.revision,
          change,
        });
        if (!next) throw new Error("Missing updated activity");
        return next;
      };
      function settings({
        row,
        mode,
      }: {
        row: CreatedProjectConversation;
        mode: ResultInputMode;
      }) {
        return {
          kind: "settings",
          editorSettings: {
            ...editorSettingsFromConversation(row),
            settings: { ...row.settings, defaultResultInputMode: mode },
          },
        } as const;
      }
      expect(activity.settings?.defaultResultInputMode).toBeUndefined();
      if (activity.status === "closed")
        expect(activity.closedResultInputMode).toBe("closing");
      const live = await update({
        row: activity,
        change: settings({ row: activity, mode: "live" }),
      });
      expect(live.closedResultInputMode).toBe(
        activity.status === "closed" ? "live" : undefined,
      );
      const closed = await update({
        row: live,
        change: { kind: "status", status: "closed" },
      });
      expect(closed.closedResultInputMode).toBe("live");
      const reopened = await update({
        row: closed,
        change: { kind: "status", status: "open" },
      });
      expect(reopened.closedResultInputMode).toBeUndefined();
      expect(reopened.settings).toEqual({
        ...activity.settings,
        defaultResultInputMode: "live",
      });
      const reclosed = await update({
        row: reopened,
        change: { kind: "status", status: "closed" },
      });
      expect(reclosed.closedResultInputMode).toBe("live");
      await expect(
        api.updateCreatedConversation({
          ...target,
          expectedRevision: closed.revision,
          change: settings({ row: closed, mode: "closing" }),
        }),
      ).resolves.toBeUndefined();
      const changed = await update({
        row: reclosed,
        change: settings({ row: reclosed, mode: "closing" }),
      });
      expect(changed.status).toBe("closed");
      expect(changed.closedResultInputMode).toBe("closing");
      const loaded = await createMockProjectsApi(options).api.loadWorkspace();
      expect(loaded.conversations.find(({ id }) => id === activity.id)).toEqual(
        changed,
      );
      expect(loaded.polisAnalysisByConversationId).toEqual(history);
    }
    const gathering = original.conversations.find(
      ({ setup }) => setup.conversationType === "gathering",
    );
    if (!gathering) throw new Error("Missing sample Gathering");
    expect(
      updateCreatedConversationSchema.safeParse({
        projectSlug: gathering.projectSlug,
        conversationId: gathering.id,
        expectedRevision: gathering.revision,
        change: {
          kind: "settings",
          editorSettings: {
            ...editorSettingsFromConversation(gathering),
            settings: { defaultResultInputMode: "live" },
          },
        },
      }).success,
    ).toBe(false);
  });
  test("order persists across publication and a later source moves only the displaced branch in the same write", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const second = createMockProjectsApi({ storage }).api;
    const { projectSlug } = input;
    await api.create(input);
    async function draft(sourceId?: string) {
      const saved = await api.createConversationDraft({
        projectSlug,
        conversationType: "gathering",
        sourceId,
      });
      if (!saved) throw new Error("Missing draft");
      return saved;
    }
    const target = await draft();
    const independent = await draft();
    const child = await draft(target.id);
    const source = await draft();
    const original = [target.id, independent.id, child.id, source.id];
    const order = async () =>
      (await second.loadWorkspace()).conversationOrders?.[projectSlug];
    expect(await order()).toEqual({ ids: original, revision: 4 });
    const template = child.editorSettings;
    if (!template?.linkedConversation) throw new Error("Missing link");
    const saved = api.saveConversationDraftSetup({
      projectSlug,
      draftId: target.id,
      change: {
        kind: "link",
        linkedConversation: {
          ...template.linkedConversation,
          sourceId: source.id,
        },
        participation: template.participation,
      },
    });
    expect(saved).toBeDefined();
    const moved = [independent.id, source.id, target.id, child.id];
    expect(await order()).toEqual({ ids: moved, revision: 5 });
    await expect(
      second.saveConversationOrder({
        projectSlug,
        ids: original,
        expectedRevision: 4,
      }),
    ).resolves.toEqual({ status: "conflict" });
    await expect(
      second.saveConversationOrder({
        projectSlug,
        ids: original,
        expectedRevision: 5,
      }),
    ).resolves.toEqual({ status: "invalid" });
    await expect(
      second.saveConversationOrder({
        projectSlug,
        ids: [...moved.slice(1), source.id],
        expectedRevision: 5,
      }),
    ).resolves.toEqual({ status: "invalid" });
    const manual = [source.id, target.id, independent.id, child.id];
    await expect(
      second.saveConversationOrder({
        projectSlug,
        ids: manual,
        expectedRevision: 5,
      }),
    ).resolves.toEqual({
      status: "saved",
      order: { ids: manual, revision: 6 },
    });
    await api.publishConversationDraft({
      projectSlug,
      draftId: independent.id,
      setup: gathering,
    });
    expect(await order()).toEqual({ ids: manual, revision: 6 });
    api.saveConversationDraftSetup({
      projectSlug,
      draftId: target.id,
      change: {
        kind: "link",
        linkedConversation: undefined,
        participation: {
          kind: "gathering",
          gatheringMode: "new",
          responseVisibility: "everyone",
          allowNewResponses: true,
        },
      },
    });
    expect(await order()).toEqual({ ids: manual, revision: 7 });
  });
  test("a choice-only survey survives refresh and settings edits on its own project", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const { projectSlug } = input;
    await api.create(input);
    await api.create({ ...input, projectSlug: "another-project" });
    const question = {
      id: crypto.randomUUID(),
      prompt: "Where do you live?",
      required: false,
      isPublicAggregateSuppressionEnabled: false,
      multiple: false,
      minSelections: 1,
      options: ["Here", "Elsewhere"].map((label) => ({
        id: crypto.randomUUID(),
        label,
      })),
    } satisfies ProjectSurveyQuestion;
    const survey = { questions: [question] };
    await api.saveProjectSurvey({
      projectSlug,
      expectedSurvey: undefined,
      survey,
    });
    const writeIn = {
      ...question,
      options: question.options.map((option) => ({
        ...option,
        allowsText: true,
      })),
    };
    await expect(
      api.saveProjectSurvey({
        projectSlug,
        expectedSurvey: survey,
        survey: { questions: [writeIn] },
      }),
    ).rejects.toThrow();
    await api.updateProjectSettings({ ...input, projectTitle: "Updated" });
    const reopened = createMockProjectsApi({ storage }).api;
    const { projects } = await reopened.loadWorkspace();
    expect(
      projects.find((project) => project.projectSlug === projectSlug)?.survey,
    ).toEqual(survey);
    expect(
      projects.find((project) => project.projectSlug === "another-project")
        ?.survey,
    ).toBeUndefined();
    expect(
      (
        await reopened.saveProjectSurvey({
          projectSlug,
          expectedSurvey: survey,
          survey,
        })
      )?.survey,
    ).toEqual(survey);
    const renamed = { ...question, prompt: "Where do you currently live?" };
    const correction = await reopened.saveProjectSurvey({
      projectSlug,
      expectedSurvey: survey,
      survey: { questions: [renamed] },
    });
    expect(correction?.survey?.questions[0]?.prompt).toBe(renamed.prompt);
    const change = {
      projectSlug,
      expectedSurvey: correction?.survey,
      survey: {
        questions: [
          {
            ...renamed,
            prompt: "Where do you work?",
            promptSemanticVersion: 2,
          },
        ],
      },
    };
    const changed = await reopened.saveProjectSurvey(change);
    expect(changed?.survey?.questions[0]?.semanticVersion).toBe(2);
    // Both editors confirmed the same wording change against the same survey.
    // The second save must recognize the revision assigned by the first save.
    expect(await reopened.saveProjectSurvey(change)).toEqual(changed);
    await expect(
      reopened.saveProjectSurvey({
        projectSlug,
        expectedSurvey: survey,
        survey: undefined,
      }),
    ).resolves.toBeUndefined();
    expect(
      (await reopened.loadWorkspace()).projects.find(
        (item) => item.projectSlug === projectSlug,
      )?.survey,
    ).toEqual(changed?.survey);
    await reopened.saveProjectSurvey({
      projectSlug,
      expectedSurvey: changed?.survey,
      survey: undefined,
    });
    const clearedProject = (await api.loadWorkspace()).projects.find(
      (project) => project.projectSlug === projectSlug,
    );
    expect(clearedProject?.survey).toBeUndefined();
  });

  test("small-count protection defaults on, preserves explicit opt-outs, and cannot be revoked after saving", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const created = await api.create(input);
    if (!created.success) throw new Error("Expected project");
    const { projectSlug } = input;
    const legacyQuestion = {
      id: crypto.randomUUID(),
      prompt: "Do you live locally?",
      required: false,
      multiple: false,
      options: ["Yes", "No"].map((label) => ({
        id: crypto.randomUUID(),
        label,
      })),
    };
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        projects: [
          {
            ...created.project,
            survey: { questions: [legacyQuestion] },
            previewSurveyCompleted: true,
          },
        ],
      }),
    );
    const saved = (await api.loadWorkspace()).projects.find(
      (project) => project.projectSlug === projectSlug,
    );
    const protectedQuestion = saved?.survey?.questions[0];
    if (!protectedQuestion) throw new Error("Expected the saved question");
    expect(protectedQuestion.isPublicAggregateSuppressionEnabled).toBe(true);
    const otherQuestion = {
      ...protectedQuestion,
      id: crypto.randomUUID(),
      prompt: "Do you work locally?",
      isPublicAggregateSuppressionEnabled: false,
    };
    const survey = { questions: [protectedQuestion, otherQuestion] };
    await api.saveProjectSurvey({
      projectSlug,
      expectedSurvey: saved.survey,
      survey,
    });
    const reopened = createMockProjectsApi({ storage }).api;
    await expect(
      reopened.saveProjectSurvey({
        projectSlug,
        expectedSurvey: survey,
        survey: {
          questions: [
            {
              ...protectedQuestion,
              isPublicAggregateSuppressionEnabled: false,
            },
            otherQuestion,
          ],
        },
      }),
    ).rejects.toThrow("Cannot disable saved small-count protection");
    expect(
      (await reopened.loadWorkspace()).projects.find(
        (project) => project.projectSlug === projectSlug,
      )?.survey,
    ).toEqual(survey);
  });

  test("loading older Riverside activities restores comparison bylines, the survey and the QV tally only on the stock activities", async () => {
    const storage = memoryStorage();
    const { api, reset } = createMockProjectsApi({
      storage,
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const { projects, conversations } = reset();
    const pair = conversations.find(
      ({ setup }) =>
        "comparisonMethod" in setup && setup.comparisonMethod === "pairwise",
    );
    const qv = conversations.find((row) => row.sampleQvSeedIds !== undefined);
    if (!pair || !qv) throw new Error("Missing starter activities");
    const legacy = {
      ...pair,
      settings: undefined,
      publicComparisonItemAuthors: undefined,
    };
    const copy = {
      ...legacy,
      id: crypto.randomUUID(),
      createdAt: "2026-10-19T10:00:00Z",
    };
    const legacyQv = { ...qv, sampleQvSeedIds: undefined };
    const copiedQv = {
      ...legacyQv,
      id: crypto.randomUUID(),
      createdAt: copy.createdAt,
    };
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        bodyFormat: "html",
        itemFormat: "html",
        projects,
        defaultProjectSlug: pair.projectSlug,
        prioritizationExamplesAdded: true,
        comparisonExampleSurveyAdded: true,
        polisExampleConversationId: conversations.find(
          (row) => row.setup.conversationType === "polis",
        )?.id,
        gatheringExampleConversationId: conversations.find(
          (row) => row.setup.conversationType === "gathering",
        )?.id,
        mappingExampleSurveyAdded: true,
        gatheringExampleSurveyAdded: true,
        conversations: [
          ...conversations.filter(
            (row) => row.id !== pair.id && row.id !== qv.id,
          ),
          legacy,
          copy,
          legacyQv,
          copiedQv,
        ],
      }),
    );
    const restored = (await api.loadWorkspace()).conversations;
    expect(restored.find((row) => row.id === qv.id)?.sampleQvSeedIds).toEqual(
      qv.seedIds,
    );
    expect(
      restored.find((row) => row.id === copiedQv.id)?.sampleQvSeedIds,
    ).toBeUndefined();
    expect(
      restored.find((row) => row.id === pair.id)?.settings?.activitySurvey,
    ).toEqual(pair.settings?.activitySurvey);
    expect(
      restored.find((row) => row.id === copy.id)?.settings?.activitySurvey,
    ).toBeUndefined();
    expect(
      restored.find((row) => row.id === pair.id)?.publicComparisonItemAuthors?.[
        pair.seedIds[0]
      ],
    ).toEqual({ username: "riverside_team", createdAt: pair.createdAt });
    expect(
      restored.find((row) => row.id === copy.id)?.publicComparisonItemAuthors,
    ).toBeUndefined();
  });

  test("a comparison edit preserves only bylines for unchanged statements, regardless of order", async () => {
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const { conversations } = await api.loadWorkspace();
    const ballot = conversations.find(
      ({ setup }) => "comparisonMethod" in setup,
    );
    if (!ballot || !("comparisonMethod" in ballot.setup))
      throw new Error("Missing sample comparison");
    const target = {
      projectSlug: ballot.projectSlug,
      conversationId: ballot.id,
    };
    const [rewrittenId, retainedId] = ballot.seedIds;
    const retained = ballot.setup.seedOpinions[1];
    const updated = await api.updateCreatedConversation({
      ...target,
      expectedRevision: ballot.revision,
      change: {
        kind: "setup",
        seedIds: [retainedId, rewrittenId],
        setup: {
          ...ballot.setup,
          seedOpinions: [retained, "Extend the library's hours."],
        },
      },
    });
    expect(updated?.publicComparisonItemAuthors).toEqual({
      [retainedId]: { username: "riverside_team", createdAt: ballot.createdAt },
    });
  });

  test.each([
    { revision: 0, expectsSurvey: true },
    { revision: 1, expectsSurvey: false },
  ])(
    "loading a pre-survey Gathering example at revision $revision",
    async ({ revision, expectsSurvey }) => {
      const storage = memoryStorage();
      const { api, reset } = createMockProjectsApi({
        storage,
        personalWorkspace: {
          organizationName: "Example",
          projectTitle: "Project",
        },
      });
      const { projects, conversations } = reset();
      const gathering = conversations.find(
        (row) => row.setup.conversationType === "gathering",
      );
      const mapping = conversations.find(
        (row) => row.setup.conversationType === "polis",
      );
      if (!gathering || !mapping) throw new Error("Missing starter activities");
      storage.setItem(
        mockProjectsStorageKey,
        JSON.stringify({
          version: 3,
          bodyFormat: "html",
          itemFormat: "html",
          projects,
          defaultProjectSlug: gathering.projectSlug,
          gatheringExampleConversationId: gathering.id,
          polisExampleConversationId: mapping.id,
          prioritizationExamplesAdded: true,
          mappingExampleSurveyAdded: true,
          conversations: conversations.map((row) =>
            row.id === gathering.id
              ? { ...row, revision, settings: undefined }
              : row,
          ),
        }),
      );
      const loadExample = async () =>
        (await api.loadWorkspace()).conversations.find(
          (row) => row.id === gathering.id,
        );
      const migrated = await loadExample();
      expect(migrated?.revision).toBe(revision);
      if (expectsSurvey)
        expect(migrated?.settings?.activitySurvey?.questions).toMatchObject([
          { required: true },
        ]);
      else expect(migrated?.settings).toBeUndefined();
      expect(await loadExample()).toEqual(migrated);
    },
  );

  test("a project survey edit leaves closed activity questions intact and they cannot be removed through activity settings", async () => {
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const { conversations } = await api.loadWorkspace();
    const activity = conversations.find(
      (record) => record.status === "closed" && record.settings?.activitySurvey,
    );
    const historicalSurvey = activity?.settings?.activitySurvey;
    if (
      !activity ||
      !historicalSurvey ||
      activity.setup.conversationType !== "prioritizing" ||
      activity.setup.prioritizationType !== "qv"
    )
      throw new Error("Missing closed activity survey");
    const { projectSlug, setup } = activity;
    const survey = {
      questions: historicalSurvey.questions.map((question) => ({
        ...question,
        id: crypto.randomUUID(),
        prompt: "New project question",
      })),
    };
    await api.saveProjectSurvey({
      projectSlug,
      expectedSurvey: undefined,
      survey,
    });
    const editorSettings = {
      title: "Renamed activity",
      description: setup.description,
      participation: {
        kind: "prioritizing",
        method: "qv",
        allowOpposition: setup.allowOpposition,
        allowParticipantStatements: false,
      },
    } satisfies ConversationEditorSettings;
    const target = {
      projectSlug,
      conversationId: activity.id,
      expectedRevision: activity.revision,
    };
    await expect(
      api.updateCreatedConversation({
        ...target,
        change: { kind: "settings", editorSettings },
      }),
    ).resolves.toBeUndefined();
    const renamed = await api.updateCreatedConversation({
      ...target,
      change: {
        kind: "settings",
        editorSettings: { ...editorSettings, settings: activity.settings },
      },
    });
    expect(renamed?.settings?.activitySurvey).toEqual(historicalSurvey);
    expect(renamed?.setup.title).toBe("Renamed activity");
  });

  const fieldId = "a1feefab-11b8-4ebd-baf6-33b931be4be3";
  const gathering = {
    title: "Suggestions",
    description: "",
    conversationType: "gathering",
    allowNewResponses: false,
    responseVisibility: "facilitators",
    responseFormat: [
      { fieldId, label: "Where?", characterLimit: 8, required: true },
    ],
    seedGatheringResponses: [[{ fieldId, value: "Library" }]],
  } satisfies ConversationSetup;
  const comparison = {
    title: "Priorities",
    description: "",
    conversationType: "prioritizing",
    prioritizationType: "comparisons",
    comparisonMethod: "bws",
    allowParticipantStatements: false,
    seedOpinions: [],
  } satisfies ConversationSetup;

  test("creating a Mapping from picker choices uses current response text and rejects missing responses", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    const { projectSlug } = input;
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Missing Gathering draft");
    const source = await api.publishConversationDraft({
      projectSlug,
      draftId: draft.id,
      setup: gathering,
    });
    if (!source) throw new Error("Missing published Gathering");
    const sourceSelection = {
      sourceId: source.id,
      selectedIds: source.seedIds,
      seenResponseIds: source.seedIds,
    };
    const mapping = {
      projectSlug,
      conversationType: "polis",
      sourceSelection,
    } as const;
    const updated = await api.updateCreatedConversation({
      projectSlug,
      conversationId: source.id,
      expectedRevision: source.revision,
      change: {
        kind: "setup",
        setup: {
          ...gathering,
          seedGatheringResponses: [[{ fieldId, value: "Park" }]],
        },
        seedIds: source.seedIds,
      },
    });
    if (!updated) throw new Error("Missing updated Gathering");
    const created = await api.createConversationDraft(mapping);
    expect(created?.editorSettings?.linkedConversation?.reviews).toEqual([
      { id: source.seedIds[0], content: "Park", accepted: true },
    ]);

    await api.updateCreatedConversation({
      projectSlug,
      conversationId: source.id,
      expectedRevision: updated.revision,
      change: {
        kind: "setup",
        setup: { ...gathering, seedGatheringResponses: [] },
        seedIds: [],
      },
    });
    await expect(api.createConversationDraft(mapping)).resolves.toBeUndefined();
  });

  test("an amendment uses the source at publication and keeps the manual response from its preview", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const { projectSlug } = input;
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Missing source draft");
    const source = await api.publishConversationDraft({
      projectSlug,
      draftId: draft.id,
      setup: gathering,
    });
    if (!source) throw new Error("Missing published source");
    const followUp = await api.createConversationDraft({
      projectSlug,
      sourceId: source.id,
      conversationType: "gathering",
    });
    if (!followUp) throw new Error("Missing linked draft");
    const manual = [{ fieldId, value: "School" }];
    const manualSetup = { ...gathering, seedGatheringResponses: [manual] };
    const currentResponse = [{ fieldId, value: "Park" }];
    await createMockProjectsApi({ storage }).api.updateCreatedConversation({
      projectSlug,
      conversationId: source.id,
      expectedRevision: source.revision,
      change: {
        kind: "setup",
        setup: { ...gathering, seedGatheringResponses: [currentResponse] },
        seedIds: source.seedIds,
      },
    });
    const manualId = crypto.randomUUID();
    const published = await api.publishConversationDraft({
      projectSlug,
      draftId: followUp.id,
      setup: manualSetup,
      manualSeedIds: [manualId],
    });
    expect(published?.setup).toMatchObject({
      seedGatheringResponses: [currentResponse, manual],
    });
    expect(
      published?.linkedSourceAtPublish?.contributions.map((row) => row.answers),
    ).toEqual([currentResponse]);
    expect(published?.seedIds.at(-1)).toBe(manualId);
  });

  test("an amendment survives reload, rejects cycles and an invalid source format, and opens once the draft is ready", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const { projectSlug } = input;
    await api.create(input);
    const original = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
    });
    if (!original) throw new Error("Missing Gathering draft");
    const amendment = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
      sourceId: original.id,
    });
    if (!amendment?.editorSettings?.linkedConversation)
      throw new Error("Missing planned amendment");
    const originalTarget = { projectSlug, draftId: original.id };
    await api.saveConversationDraftSettings({
      ...originalTarget,
      editorSettings: {
        title: gathering.title,
        description: "",
        participation: {
          kind: "gathering",
          gatheringMode: "new",
          responseVisibility: "facilitators",
          allowNewResponses: true,
        },
      },
    });
    const saveFormat = (label: string) =>
      api.saveConversationDraftSetup({
        ...originalTarget,
        change: {
          kind: "content",
          authoringContent: {
            statements: [],
            responses: [],
            format: gathering.responseFormat.map((field) => ({
              ...field,
              label,
            })),
          },
        },
      });
    saveFormat("");
    const setup = {
      ...gathering,
      title: "Round two",
      seedGatheringResponses: [],
    };
    const publish = { projectSlug, draftId: amendment.id, setup };
    await expect(
      api.publishConversationDraft(publish),
    ).resolves.toBeUndefined();
    expect(
      api.saveConversationDraftSetup({
        projectSlug,
        draftId: original.id,
        change: {
          kind: "link",
          participation: amendment.editorSettings.participation,
          linkedConversation: {
            ...amendment.editorSettings.linkedConversation,
            sourceId: amendment.id,
          },
        },
      }),
    ).toBeUndefined();
    saveFormat("Where?");
    const reopened = createMockProjectsApi({ storage }).api;
    const before = storage.getItem(mockProjectsStorageKey);
    await expect(
      reopened.publishConversationDraft({
        ...publish,
        setup: { ...setup, responseVisibility: "everyone" },
      }),
    ).resolves.toBeUndefined();
    expect(storage.getItem(mockProjectsStorageKey)).toBe(before);
    await expect(
      reopened.publishConversationDraft(publish),
    ).resolves.toMatchObject({
      linkedConversation: { sourceId: original.id },
      linkedSourceAtPublish: { status: "draft", contributions: [] },
    });
    expect(
      (await reopened.loadWorkspace()).drafts.map(({ id }) => id),
    ).toContain(original.id);
  });

  test("unlinking a draft preserves manual content and rejects a replacement source from another project", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const { projectSlug } = input;
    await api.create(input);
    await api.create({ ...input, projectSlug: "elsewhere" });
    const source = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
    });
    const otherSource = await api.createConversationDraft({
      projectSlug: "elsewhere",
      conversationType: "gathering",
    });
    if (!source || !otherSource) throw new Error("Missing Gathering drafts");
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "prioritizing",
      sourceId: source.id,
    });
    if (!draft?.editorSettings?.linkedConversation)
      throw new Error("Missing linked draft");
    const target = { projectSlug, draftId: draft.id };
    const { participation, linkedConversation } = draft.editorSettings;
    const authoringContent = {
      statements: [{ id: "manual", content: "Library" }],
      responses: [],
      format: [],
    };
    expect(
      api.saveConversationDraftSetup({
        ...target,
        change: { kind: "content", authoringContent },
      })?.editorSettings?.linkedConversation?.sourceId,
    ).toBe(source.id);
    expect(
      api.saveConversationDraftSetup({
        ...target,
        change: {
          kind: "link",
          participation,
          linkedConversation: {
            ...linkedConversation,
            sourceId: otherSource.id,
          },
        },
      }),
    ).toBeUndefined();
    expect(
      (await api.loadWorkspace()).drafts.find(({ id }) => id === draft.id)
        ?.editorSettings?.linkedConversation?.sourceId,
    ).toBe(source.id);
    api.saveConversationDraftSetup({
      ...target,
      change: { kind: "link", participation, linkedConversation: undefined },
    });
    const reopened = createMockProjectsApi({ storage }).api;
    const saved = (await reopened.loadWorkspace()).drafts.find(
      ({ id }) => id === draft.id,
    );
    expect(saved?.authoringContent).toEqual(authoringContent);
    expect(saved?.editorSettings?.linkedConversation).toBeUndefined();
  });

  test("a Mapping confirmation for an older selection cannot publish the new one", async () => {
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Test",
        projectTitle: "Test project",
      },
    });
    const workspace = await api.loadWorkspace();
    const projectSlug = workspace.projects[0].projectSlug;
    const source = projectLinkedConversationSources({
      ...workspace,
      projectSlug,
      untitled: "Untitled",
    }).find((row) => row.conversationType === "gathering");
    if (!source) throw new Error("Missing Gathering example");
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "polis",
      sourceSelection: {
        sourceId: source.id,
        selectedIds: ["garden"],
        seenResponseIds: ["garden", "compost"],
        mappingOutputLanguageCode: "fr",
      },
    });
    const previous = draft?.editorSettings?.linkedConversation;
    if (!draft?.editorSettings || !previous)
      throw new Error("Missing linked Mapping");
    expect(previous.selectedIds).toEqual(["garden"]);
    expect(previous.mappingOutputLanguageCode).toBe("fr");
    expect(previous.reviews).toMatchObject([{ id: "garden", accepted: true }]);
    // "compost" was unchecked; "shadetrees" arrived outside the picker snapshot.
    const pending = pendingMappingResponseIds({ link: previous, source });
    expect(pending).toContain("shadetrees");
    expect(pending).not.toContain("compost");
    const current = selectLinkedConversation({
      source,
      targetType: "polis",
      selection: "specific",
      selectedIds: [],
      previous,
    });
    const target = { projectSlug, draftId: draft.id };
    api.saveConversationDraftSetup({
      ...target,
      change: {
        kind: "link",
        linkedConversation: current,
        participation: draft.editorSettings.participation,
      },
    });
    const setup = {
      conversationType: "polis",
      title: "Map",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: ["Keep the park accessible."],
    } satisfies ConversationSetup;
    await expect(
      api.publishConversationDraft({
        ...target,
        setup,
        linkedConversation: previous,
      }),
    ).resolves.toBeUndefined();
    await expect(
      api.publishConversationDraft({
        ...target,
        setup,
        linkedConversation: { ...current, closeSourceOnPublish: false },
      }),
    ).resolves.toMatchObject({ setup });
  });

  test("an old Mapping snapshot recognizes later responses without selecting previously unchecked responses", async () => {
    const { api, reset } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Garden",
      },
    });
    const workspace = reset();
    const projectSlug = workspace.projects[0].projectSlug;
    const source = projectLinkedConversationSources({
      ...workspace,
      projectSlug,
      untitled: "",
    }).find((row) => row.conversationType === "gathering");
    if (!source) throw new Error("Missing example Gathering");
    const draft = await api.createConversationDraft({
      projectSlug,
      sourceId: source.id,
      conversationType: "polis",
    });
    if (!draft?.editorSettings) throw new Error("Missing Mapping draft");
    const original = selectLinkedConversation({
      source,
      targetType: "polis",
      selection: "specific",
      selectedIds: ["garden"],
    });
    delete original.seenResponseIds; // Earlier snapshots only recorded selected IDs.
    api.saveConversationDraftSetup({
      projectSlug,
      draftId: draft.id,
      change: {
        kind: "link",
        linkedConversation: original,
        participation: draft.editorSettings.participation,
      },
    });
    const restored = (await api.loadWorkspace()).drafts.find(
      (row) => row.id === draft.id,
    )?.editorSettings?.linkedConversation;
    if (!restored) throw new Error("Missing restored link");
    expect(restored.selectedIds).toEqual(["garden"]);
    expect(restored.mappingGeneration).toEqual(original.mappingGeneration);
    expect(
      pendingMappingResponseIds({
        link: restored,
        source: {
          ...source,
          contributions: [
            ...source.contributions,
            { id: "late", content: "More garden beds" },
          ],
        },
      }),
    ).toEqual(["late"]);
  });

  test("an amendment copies only the chosen participant response and the next ranking uses the amended Gathering", async () => {
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Test",
        projectTitle: "Test project",
      },
    });
    const snapshot = await api.loadWorkspace();
    const projectSlug = snapshot.projects[0].projectSlug;
    const activities = projectLinkedConversationSources({
      ...snapshot,
      projectSlug,
      untitled: "Untitled",
    });
    const source = activities.find(
      (row) => row.conversationType === "gathering",
    );
    const original = snapshot.conversations.find(
      (row) => row.id === source?.id,
    );
    if (!source || original?.setup.conversationType !== "gathering")
      throw new Error("Missing Gathering example");
    const ranking = await api.createConversationDraft({
      projectSlug,
      conversationType: "prioritizing",
      sourceId: source.id,
    });
    if (!ranking) throw new Error("Missing ranking");
    await expect(
      api.publishConversationDraft({
        projectSlug,
        draftId: ranking.id,
        setup: { ...comparison, allowParticipantStatements: true },
      }),
    ).resolves.toBeUndefined();
    const ranked = await api.publishConversationDraft({
      projectSlug,
      draftId: ranking.id,
      setup: comparison,
    });
    if (!ranked) throw new Error("Ranking not created");
    const [suggestion] = nextLinkedConversationSuggestions({
      source: { ...ranked, conversationType: "prioritizing" },
      linkedSource: source,
    });
    expect(suggestion).toEqual({
      targetType: "gathering",
      sourceId: source.id,
    });
    const amendment = await api.createConversationDraft({
      projectSlug,
      conversationType: suggestion.targetType,
      sourceId: suggestion.sourceId,
    });
    if (!amendment) throw new Error("Missing amendment");
    const linkedConversation = selectLinkedConversation({
      source,
      targetType: "gathering",
      selection: "specific",
      selectedIds: ["compost"],
    });
    const amended = await api.publishConversationDraft({
      projectSlug,
      draftId: amendment.id,
      linkedConversation,
      setup: { ...original.setup, seedGatheringResponses: [] },
    });
    expect(
      amended?.copiedParticipantResponses?.map((row) => row.authorUsername),
    ).toEqual(["blue_basil"]);
    const next = projectLinkedConversationSources({
      ...(await api.loadWorkspace()),
      projectSlug,
      untitled: "Untitled",
    });
    const revised = next.find((row) => row.id === amendment.id);
    if (!revised) throw new Error("Missing amended Gathering");
    expect(revised.contributions).toHaveLength(1);
    expect(
      nextLinkedConversationSuggestions({
        source: revised,
        linkedSource: source,
      }),
    ).toEqual([
      { targetType: "prioritizing", sourceId: amendment.id },
      { targetType: "polis", sourceId: amendment.id },
    ]);
  });
  test("removing the first of two identical responses preserves the second response’s linked identity after reload", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const projectSlug = input.projectSlug;
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Missing Gathering draft");
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const created = await api.publishConversationDraft({
      projectSlug,
      draftId: draft.id,
      setup: {
        ...gathering,
        seedGatheringResponses: [
          ...gathering.seedGatheringResponses,
          ...gathering.seedGatheringResponses,
        ],
      },
      manualSeedIds: [first, second],
    });
    if (!created) throw new Error("Missing Gathering");
    await api.updateCreatedConversation({
      projectSlug,
      conversationId: created.id,
      expectedRevision: created.revision,
      change: { kind: "setup", setup: gathering, seedIds: [second] },
    });
    const snapshot = await createMockProjectsApi({
      storage,
    }).api.loadWorkspace();
    const [source] = projectLinkedConversationSources({
      ...snapshot,
      projectSlug,
      untitled: "Untitled",
    });
    expect(source.contributions.map((row) => row.id)).toEqual([second]);
  });

  test("publishing freezes complete Gathering answers in field order and consumes the draft once", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    await api.create(input);
    const noteId = "84b6e850-fcb9-46ec-a247-e11a8bd27081";
    const setup = {
      ...gathering,
      responseFormat: [
        {
          fieldId: noteId,
          label: "Why?",
          characterLimit: 120,
          required: false,
        },
        ...gathering.responseFormat,
      ],
    };
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: setup.conversationType,
    });
    if (!draft) throw new Error("Expected draft");
    const publish = {
      projectSlug: draft.projectSlug,
      draftId: draft.id,
      setup,
    };
    const created = await api.publishConversationDraft(publish);
    expect(created).toMatchObject({
      id: draft.id,
      projectSlug: draft.projectSlug,
      setup: {
        seedGatheringResponses: [
          [
            { fieldId: noteId, value: "" },
            { fieldId, value: "Library" },
          ],
        ],
      },
    });
    await expect(
      api.publishConversationDraft(publish),
    ).resolves.toBeUndefined();
    const reopened = await createMockProjectsApi({
      storage,
    }).api.loadWorkspace();
    expect(reopened.drafts).toEqual([]);
    expect(reopened.conversations).toEqual([created]);
  });

  test("an invalid or mismatched promotion leaves the original draft available", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Expected Gathering draft");
    const target = { projectSlug: draft.projectSlug, draftId: draft.id };
    const before = storage.getItem(mockProjectsStorageKey);
    await expect(
      api.publishConversationDraft({ ...target, setup: comparison }),
    ).resolves.toBeUndefined();
    await expect(
      api.publishConversationDraft({
        ...target,
        projectSlug: "elsewhere",
        setup: gathering,
      }),
    ).resolves.toBeUndefined();
    await expect(
      api.publishConversationDraft({
        ...target,
        setup: { ...gathering, seedGatheringResponses: [[]] },
      }),
    ).rejects.toThrow();
    expect(storage.getItem(mockProjectsStorageKey)).toBe(before);
  });

  test("explicit activity settings survive publication and unrelated edits until reset", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Expected draft");
    const settings = {
      authentication: "guest",
      emailUpdates: "off",
      languageSettings: {
        dynamicTranslationEnabled: true,
        targetLanguageCodes: ["fr"],
      },
      isIndexed: false,
    } satisfies ConversationSettings;
    const editorSettings = {
      title: gathering.title,
      description: "",
      participation: {
        kind: "gathering",
        gatheringMode: "new",
        allowNewResponses: false,
        responseVisibility: "facilitators",
      },
      settings,
    } satisfies ConversationEditorSettings;
    const draftTarget = { projectSlug: draft.projectSlug, draftId: draft.id };
    const enableEmail = {
      ...editorSettings,
      settings: { ...settings, emailUpdates: "ask" },
    } satisfies ConversationEditorSettings;
    // A mock caller cannot bypass the disabled "Ask participants" control.
    expect(
      await api.saveConversationDraftSettings({
        ...draftTarget,
        editorSettings: enableEmail,
      }),
    ).toBeUndefined();
    const saved = await api.saveConversationDraftSettings({
      ...draftTarget,
      editorSettings,
    });
    expect(saved?.editorSettings?.settings).toEqual(settings);
    await api.updateProjectSettings({
      ...input,
      authentication: "account_required",
    });
    const created = await api.publishConversationDraft({
      projectSlug: draft.projectSlug,
      draftId: draft.id,
      setup: gathering,
    });
    if (!created) throw new Error("Missing Gathering");
    expect(created.settings).toEqual(settings);
    const target = { projectSlug: draft.projectSlug, conversationId: draft.id };
    const updated = await api.updateCreatedConversation({
      ...target,
      expectedRevision: 0,
      change: {
        kind: "setup",
        setup: { ...gathering, title: "Renamed" },
        seedIds: created.seedIds,
      },
    });
    expect(updated?.settings).toEqual(settings);
    expect(
      await api.updateCreatedConversation({
        ...target,
        expectedRevision: 1,
        change: { kind: "settings", editorSettings: enableEmail },
      }),
    ).toBeUndefined();
    expect(
      await api.updateCreatedConversation({
        ...target,
        expectedRevision: 1,
        change: {
          kind: "settings",
          editorSettings: {
            ...editorSettings,
            participation: {
              ...editorSettings.participation,
              responseVisibility: "everyone",
            },
          },
        },
      }),
    ).toBeUndefined();
    await api.updateCreatedConversation({
      ...target,
      expectedRevision: 1,
      change: {
        kind: "settings",
        editorSettings: {
          ...editorSettings,
          title: "Reset to project defaults",
          settings: {},
        },
      },
    });
    const reopened = await createMockProjectsApi({
      storage,
    }).api.loadWorkspace();
    expect(reopened.conversations[0]?.settings).toEqual({});
    expect(reopened.conversations[0]?.setup).toEqual({
      ...gathering,
      title: "Reset to project defaults",
    });
  });

  test("creating comparisons has no seed minimum; quadratic voting requires an item", () => {
    expect(conversationSetupSchema.safeParse(comparison).success).toBe(true);
    expect(
      conversationSetupSchema.safeParse({
        title: "QV",
        description: "",
        conversationType: "prioritizing",
        prioritizationType: "qv",
        allowOpposition: true,
        seedStatements: [],
      }).success,
    ).toBe(false);
  });

  test("publication rechecks the email contact without consuming an ineligible draft", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    const contact = {
      email: "organizer@example.org",
      isFullImagePath: true,
    } satisfies NonNullable<typeof input.contact>;
    await api.create({ ...input, contact });
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: "polis",
    });
    if (!draft) throw new Error("Expected draft");
    const target = { projectSlug: draft.projectSlug, draftId: draft.id };
    const setup = {
      conversationType: "polis",
      title: "Walkability",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: [],
    } satisfies ConversationSetup;
    await api.saveConversationDraftSettings({
      ...target,
      editorSettings: {
        title: setup.title,
        description: "",
        participation: {
          kind: "polis",
          display: "feed",
          allowNewOpinions: true,
        },
        settings: { emailUpdates: "ask" },
      },
    });
    await api.updateProjectSettings(input);
    expect(
      await api.publishConversationDraft({ ...target, setup }),
    ).toBeUndefined();
    await api.updateProjectSettings({ ...input, contact });
    expect(
      await api.publishConversationDraft({ ...target, setup }),
    ).toMatchObject({
      id: draft.id,
      settings: { emailUpdates: "ask" },
    });
  });

  const qv = {
    title: "QV",
    description: "",
    conversationType: "prioritizing",
    prioritizationType: "qv",
    allowOpposition: true,
    seedStatements: [],
  } satisfies ConversationSetup;

  test("a Plural Voting Mapping closes with the confirmed QV change only", async () => {
    const { api, reset } = createMockProjectsApi({
      storage: memoryStorage(),
      personalWorkspace: {
        organizationName: "Example",
        projectTitle: "Project",
      },
    });
    const mapping = reset().conversations.find(
      (row) => row.setup.conversationType === "polis",
    );
    if (!mapping) throw new Error("Missing Mapping");
    const { projectSlug } = mapping;
    const draft = await api.createConversationDraft({
      projectSlug,
      conversationType: "prioritizing",
    });
    if (!draft) throw new Error("Missing QV draft");
    const setup = {
      ...qv,
      seedStatements: [{ content: "Shade trees" }],
      rankingConfig: {
        enabled: true,
        defaultOptionId: "raw",
        options: [
          {
            id: crypto.randomUUID(),
            label: "Mapping groups",
            sources: [{ kind: "mapping", conversationId: mapping.id }],
          },
        ],
      },
    } satisfies ConversationSetup;
    const publish = { projectSlug, draftId: draft.id, setup };
    const mappingStatus = async () =>
      (await api.loadWorkspace()).conversations.find(
        (row) => row.id === mapping.id,
      )?.status;
    expect(
      await api.publishConversationDraft({
        ...publish,
        closeMappingIds: [mapping.id, crypto.randomUUID()],
      }),
    ).toBeUndefined();
    expect(await mappingStatus()).toBe("open");
    const created = await api.publishConversationDraft({
      ...publish,
      closeMappingIds: [],
    });
    if (!created) throw new Error("Missing published QV");
    expect(await mappingStatus()).toBe("open");

    const edit = {
      conversationId: created.id,
      projectSlug,
      expectedRevision: created.revision,
      change: {
        kind: "setup",
        seedIds: created.seedIds,
        setup: {
          ...setup,
          rankingConfig: {
            ...setup.rankingConfig,
            defaultOptionId: setup.rankingConfig.options[0].id,
          },
        },
        closeMappingIds: [mapping.id],
      },
    } satisfies UpdateCreatedConversationInput;
    expect(
      await api.updateCreatedConversation({
        ...edit,
        expectedRevision: created.revision + 1,
      }),
    ).toBeUndefined();
    expect(await mappingStatus()).toBe("open");
    expect(await api.updateCreatedConversation(edit)).toBeDefined();
    expect(await mappingStatus()).toBe("closed");
  });

  test("QV rejects new duplicate statements but can still save an activity with older duplicates", () => {
    const initial = {
      ...qv,
      seedStatements: [{ content: "<p>Shade trees</p>" }],
    };
    const duplicate = {
      ...initial,
      seedStatements: [
        ...initial.seedStatements,
        { content: "<strong>SHADE   trees</strong>" },
      ],
    };
    const current = {
      id: fieldId,
      projectSlug: input.projectSlug,
      createdAt: "2026-11-17T12:00:00.000Z",
      status: "open",
      revision: 0,
      setup: initial,
      seedIds: [fieldId],
    } as const;
    expect(conversationSetupSchema.safeParse(duplicate).success).toBe(false);
    expect(canApplyPublishedSetup({ current, next: duplicate })).toBe(false);
    expect(
      canApplyPublishedSetup({
        current: { ...current, setup: duplicate },
        next: { ...duplicate, title: "Renamed" },
      }),
    ).toBe(true);
  });

  test("all Prioritizing methods enforce document budgets rather than the Mapping statement limit", () => {
    const atLimit = `<p>${"e\u0301".repeat(5000)}</p>`;
    // Each family is one grapheme but 25 UTF-8 bytes.
    const atByteLimit = "👨‍👩‍👧‍👦".repeat(2400);
    for (const makeSetup of [
      (content: string) => ({ ...qv, seedStatements: [{ content }] }),
      (content: string) => ({ ...comparison, seedOpinions: [content] }),
    ]) {
      expect(
        conversationSetupSchema.safeParse(makeSetup(atLimit)).success,
      ).toBe(true);
      expect(
        conversationSetupSchema.safeParse(makeSetup(atByteLimit)).success,
      ).toBe(true);
      for (const invalid of [atLimit + "x", "<p><br></p>", atByteLimit + "x"])
        expect(
          conversationSetupSchema.safeParse(makeSetup(invalid)).success,
        ).toBe(false);
    }
    expect(
      conversationSetupSchema.safeParse({
        ...qv,
        seedStatements: [{ title: "Legacy shape" }],
      }).success,
    ).toBe(false);
    expect(
      conversationSetupSchema.safeParse({
        ...comparison,
        seedOpinions: [
          "<strong>Safer crossings</strong>",
          "<p>Safer crossings</p>",
        ],
      }).success,
    ).toBe(false);
    expect(
      conversationSetupSchema.safeParse({
        ...qv,
        seedStatements: [
          { content: "<p>Hello <em>world</em>!</p><script>ignored</script>" },
        ],
      }).data,
    ).toMatchObject({
      seedStatements: [{ content: "<p>Hello <em>world</em>!</p>" }],
    });
  });

  test("reopening a two-field mock record preserves literal and oversized text without enabling oversized new writes", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const created = await api.create(input);
    if (!created.success) throw new Error("Expected project");
    const long = "é".repeat(5001);
    const id = crypto.randomUUID();
    const target = { projectSlug: input.projectSlug, conversationId: id };
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        bodyFormat: "html",
        projects: [created.project],
        conversations: [
          {
            projectSlug: input.projectSlug,
            id,
            createdAt: created.project.createdAt,
            setup: {
              ...qv,
              seedStatements: [{ title: "A <b> & B", description: long }],
            },
          },
          {
            projectSlug: input.projectSlug,
            id: crypto.randomUUID(),
            createdAt: created.project.createdAt,
            setup: { ...comparison, seedOpinions: ["Literal <i>markup</i>"] },
          },
        ],
      }),
    );
    const records = (await api.loadWorkspace()).conversations;
    const setup = records[0].setup;
    if (
      setup.conversationType !== "prioritizing" ||
      setup.prioritizationType !== "qv"
    )
      throw new Error("Expected QV");
    const document = setup.seedStatements[0].content;
    expect(prioritizationItemText(document)).toBe(`A <b> & B\n\n${long}`);
    expect(document).toContain("<strong>A &lt;b&gt;");
    expect(records[1].setup).toMatchObject({
      seedOpinions: ["Literal &lt;i&gt;markup&lt;/i&gt;"],
    });
    expect(conversationSetupSchema.safeParse(setup).success).toBe(false);
    await expect(
      api.updateCreatedConversation({
        ...target,
        expectedRevision: 0,
        change: {
          kind: "setup",
          setup: {
            ...setup,
            seedStatements: [...setup.seedStatements, ...setup.seedStatements],
          },
          seedIds: [...records[0].seedIds, crypto.randomUUID()],
        },
      }),
    ).rejects.toThrow();
    await expect(
      api.updateCreatedConversation({
        ...target,
        expectedRevision: 0,
        change: {
          kind: "setup",
          setup: { ...setup, title: "Renamed" },
          seedIds: records[0].seedIds,
        },
      }),
    ).resolves.toMatchObject({ revision: 1 });
    await expect(
      api.updateCreatedConversation({
        ...target,
        expectedRevision: 1,
        change: {
          kind: "setup",
          setup: { ...setup, seedStatements: [{ content: "<p>Shorter</p>" }] },
          seedIds: records[0].seedIds,
        },
      }),
    ).resolves.toMatchObject({ revision: 2 });
    expect((await api.loadWorkspace()).conversations).toMatchObject([
      { setup: { seedStatements: [{ content: "<p>Shorter</p>" }] } },
      { setup: { seedOpinions: ["Literal &lt;i&gt;markup&lt;/i&gt;"] } },
    ]);
  });

  test("Mapping enforces batch limits without capping the total number of seeds", () => {
    const setup = {
      conversationType: "polis",
      title: "Ideas",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: Array.from({ length: 51 }, (_, i) => `Statement ${i + 1}`),
    } satisfies ConversationSetup;
    expect(conversationSetupSchema.safeParse(setup).success).toBe(false);
    const current = {
      seedIds: [],
      id: fieldId,
      projectSlug: input.projectSlug,
      createdAt: "2026-11-17T12:00:00.000Z",
      status: "open",
      revision: 0,
    } as const;
    expect(
      canApplyPublishedSetup({
        current: { ...current, setup: { ...setup, seedOpinions: [] } },
        next: setup,
      }),
    ).toBe(false);
    expect(
      canApplyPublishedSetup({
        current: {
          ...current,
          setup: { ...setup, seedOpinions: setup.seedOpinions.slice(0, 50) },
        },
        next: setup,
      }),
    ).toBe(true);
    expect(
      canApplyPublishedSetup({
        current: { ...current, setup },
        next: { ...setup, seedOpinions: [] },
      }),
    ).toBe(false);
  });

  test("a closed Gathering can remove a seed but cannot replace it or change the frozen format", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    await api.create(input);
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: "gathering",
    });
    if (!draft) throw new Error("Expected draft");
    const initial = await api.publishConversationDraft({
      projectSlug: draft.projectSlug,
      draftId: draft.id,
      setup: gathering,
    });
    if (!initial) throw new Error("Expected activity");
    const target = { projectSlug: draft.projectSlug, conversationId: draft.id };
    const closed = await api.updateCreatedConversation({
      ...target,
      expectedRevision: initial.revision,
      change: { kind: "status", status: "closed" },
    });
    if (!closed) throw new Error("Expected closure");
    await expect(
      api.updateCreatedConversation({
        ...target,
        expectedRevision: initial.revision,
        change: { kind: "status", status: "open" },
      }),
    ).resolves.toBeUndefined();
    const closedTarget = { ...target, expectedRevision: closed.revision };
    expect(
      updateCreatedConversationSchema.safeParse({
        ...closedTarget,
        change: { kind: "status" },
      }).success,
    ).toBe(false);
    const closedBytes = storage.getItem(mockProjectsStorageKey);
    await expect(
      api.updateCreatedConversation({
        ...closedTarget,
        change: {
          kind: "setup",
          setup: gathering,
          seedIds: [crypto.randomUUID()],
        },
      }),
    ).resolves.toBeUndefined();
    await expect(
      api.updateCreatedConversation({
        ...closedTarget,
        change: { kind: "status", status: "closed" },
      }),
    ).resolves.toEqual(closed);
    expect(storage.getItem(mockProjectsStorageKey)).toBe(closedBytes);
    await expect(
      api.updateCreatedConversation({
        ...closedTarget,
        change: {
          kind: "setup",
          setup: {
            ...gathering,
            seedGatheringResponses: [[{ fieldId, value: "Museum" }]],
          },
          seedIds: closed.seedIds,
        },
      }),
    ).resolves.toBeUndefined();
    await expect(
      api.updateCreatedConversation({
        ...closedTarget,
        change: {
          kind: "setup",
          seedIds: closed.seedIds,
          setup: {
            ...gathering,
            responseFormat: gathering.responseFormat.map((f) => ({
              ...f,
              label: "New label",
            })),
          },
        },
      }),
    ).resolves.toBeUndefined();
    const edited = await api.updateCreatedConversation({
      ...closedTarget,
      change: {
        kind: "setup",
        seedIds: [],
        setup: {
          ...gathering,
          allowNewResponses: true,
          seedGatheringResponses: [],
        },
      },
    });
    if (!edited) throw new Error("Expected deletion");
    const reopened = await api.updateCreatedConversation({
      ...target,
      expectedRevision: edited.revision,
      change: { kind: "status", status: "open" },
    });
    expect(reopened).toMatchObject({
      status: "open",
      setup: { seedGatheringResponses: [], allowNewResponses: true },
    });
    const loaded = await createMockProjectsApi({ storage }).api.loadWorkspace();
    expect(loaded.conversations).toEqual([reopened]);
  });

  test("starts empty without manufacturing user projects", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    expect(await api.loadWorkspace()).toEqual({
      projects: [],
      drafts: [],
      conversations: [],
    });
    expect((await api.getCreationOptions()).organizations).toHaveLength(2);
  });

  test("provisions one editable personal project without replacing earlier projects", async () => {
    const storage = memoryStorage();
    const legacy = createMockProjectsApi({ storage });
    const prior = await legacy.api.create(input);
    if (!prior.success) throw new Error("Expected a new project");

    const options = {
      storage,
      personalWorkspace: {
        organizationName: "Personal organisation",
        projectTitle: "My project",
      },
    };
    const { api } = createMockProjectsApi(options);
    const initial = await api.loadWorkspace();
    const starter = initial.projects.find(
      (project) => project.projectTitle === "My project",
    );
    if (!starter) throw new Error("Expected a default project");
    expect(initial.projects).toEqual([starter, prior.project]);
    expect(starter).toMatchObject({
      directoryVisibility: "unlisted",
      ownerOrganizationSlugs: ["personal-organization"],
    });
    expect(initial.conversations).toMatchObject([
      {
        projectSlug: starter.projectSlug,
        setup: { conversationType: "polis" },
      },
      {
        projectSlug: starter.projectSlug,
        setup: { comparisonMethod: "pairwise" },
      },
      { projectSlug: starter.projectSlug, setup: { comparisonMethod: "bws" } },
      { projectSlug: starter.projectSlug, setup: { prioritizationType: "qv" } },
      {
        projectSlug: starter.projectSlug,
        setup: { conversationType: "gathering" },
      },
    ]);
    const polis = initial.conversations[0];
    expect(
      initial.polisAnalysisByConversationId?.[polis.id]?.current,
    ).toMatchObject({
      participantCount: 312,
      voteCount: 2449,
    });
    expect(polis.seedIds).not.toContain("drinking-tap");
    expect(polis.seedIds).not.toContain("delivery-bay");
    expect((await api.getCreationOptions()).defaultOwnerOrganizationSlug).toBe(
      "civic-tomorrow",
    );

    await api.updateProjectSettings({ ...starter, projectTitle: "Renamed" });
    const reopened = await createMockProjectsApi(options).api.loadWorkspace();
    expect(reopened.conversations).toEqual(initial.conversations);
    const workspaceIds = new Set(reopened.conversations.map(({ id }) => id));
    expect(
      Object.keys(reopened.polisAnalysisByConversationId ?? {}).filter((id) =>
        workspaceIds.has(id),
      ),
    ).toEqual([polis.id]);
    const gathering = initial.conversations.find(
      ({ setup }) => setup.conversationType === "gathering",
    );
    if (!gathering) throw new Error("Expected a Gathering activity");
    const participantResponses =
      reopened.gatheringParticipantResponsesByConversationId;
    expect(
      [...(participantResponses?.keys() ?? [])].filter((id) =>
        workspaceIds.has(id),
      ),
    ).toEqual([gathering.id]);
    expect(participantResponses?.get(gathering.id)?.length).toBeGreaterThan(0);
    expect(reopened.projects).toEqual([
      { ...starter, projectTitle: "Renamed" },
      prior.project,
    ]);
  });

  test("persists a creation across adapter instances in the same tab", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({
      storage,
      now: () => new Date("2026-11-17T12:00:00Z"),
    });
    const result = await api.create(input);
    expect(result.success).toBe(true);
    const reloaded = createMockProjectsApi({ storage });
    expect(
      (await reloaded.api.loadWorkspace()).projects.find(
        (item) => item.projectSlug === "riverside",
      ),
    ).toMatchObject({
      ...input,
      projectId: 1,
      createdAt: "2026-11-17T12:00:00.000Z",
      ownerOrganizations: [{ organizationSlug: "civic-tomorrow" }],
    });
  });

  test("persists directory visibility separately from settings and conversation drafts", async () => {
    const storage = memoryStorage();
    const { api, reset } = createMockProjectsApi({ storage });
    const created = await api.create(input);
    if (!created.success) throw new Error("Expected a new project");
    expect(created.project.directoryVisibility).toBe("unlisted");
    const draft = await api.createConversationDraft({
      projectSlug: input.projectSlug,
      conversationType: "polis",
    });
    expect(draft).toMatchObject({
      projectSlug: input.projectSlug,
      conversationType: "polis",
    });
    await api.setProjectDirectoryVisibility({
      projectSlug: input.projectSlug,
      directoryVisibility: "listed",
    });
    const settings = {
      ...created.project,
      projectId: 999,
      projectTitle: "A new project title",
      body: "<p>Updated <strong>description</strong></p>",
    };
    await api.updateProjectSettings(settings);
    const { api: reopened } = createMockProjectsApi({ storage });
    expect(await reopened.loadWorkspace()).toMatchObject({
      projects: [
        {
          directoryVisibility: "listed",
          projectId: created.project.projectId,
          projectSlug: input.projectSlug,
          projectTitle: settings.projectTitle,
          body: settings.body,
        },
      ],
      drafts: [draft],
    });
    reset();
    expect(await reopened.loadWorkspace()).toEqual({
      projects: [],
      drafts: [],
      conversations: [],
    });
  });

  test("reads earlier mock publication choices as directory visibility", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const created = await api.create(input);
    if (!created.success) throw new Error("Expected a new project");
    const { directoryVisibility, ...project } = created.project;
    expect(directoryVisibility).toBe("unlisted");
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        bodyFormat: "html",
        projects: [{ ...project, isPublished: true }],
      }),
    );
    expect((await api.loadWorkspace()).projects).toMatchObject([
      { projectSlug: input.projectSlug, directoryVisibility: "listed" },
    ]);
  });

  test("does not leak mock state between browser tabs/SSR workspaces", async () => {
    const first = createMockProjectsApi({ storage: memoryStorage() });
    const second = createMockProjectsApi({ storage: memoryStorage() });
    await first.api.create(input);
    expect(await second.api.loadWorkspace()).toEqual({
      projects: [],
      drafts: [],
      conversations: [],
    });
  });

  test("rejects duplicate slugs and unknown owners without writing", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    await api.create(input);
    expect(await api.create(input)).toEqual({
      success: false,
      reason: "project_slug_already_exists",
    });
    expect(
      await api.create({
        ...input,
        projectSlug: "another",
        ownerOrganizationSlugs: ["not-authorized"],
      }),
    ).toEqual({ success: false, reason: "organization_not_allowed" });
    expect((await api.loadWorkspace()).projects).toHaveLength(1);
  });

  test("does not expose mutable fixture or stored references", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    await api.create(input);
    const options = await api.getCreationOptions();
    const owner = options.organizations.at(0);
    if (owner) owner.name = "Modified";
    const { projects } = await api.loadWorkspace();
    const project = projects.at(0);
    if (project) project.projectTitle = "Modified";
    expect((await api.getCreationOptions()).organizations.at(0)?.name).toBe(
      "Civic Tomorrow Collective",
    );
    expect(
      (await api.loadWorkspace()).projects.find(
        (item) => item.projectSlug === "riverside",
      )?.projectTitle,
    ).toBe(input.projectTitle);
  });

  test("fails explicitly for malformed saved data", async () => {
    const storage = memoryStorage();
    storage.setItem(mockProjectsStorageKey, '{"version":4,"projects":[]}');
    const { api } = createMockProjectsApi({ storage });
    await expect(api.loadWorkspace()).rejects.toThrow();
    expect(storage.getItem(mockProjectsStorageKey)).toContain('"version":4');
  });

  test("rejects stored owner identities that contradict the selected owners", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const result = await api.create(input);
    if (!result.success)
      throw new Error("Expected fixture creation to succeed");
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        projects: [
          {
            ...result.project,
            ownerOrganizationSlugs: ["another-owner"],
          },
        ],
      }),
    );
    await expect(api.loadWorkspace()).rejects.toThrow();
  });

  test("never returns success for a failed persistence write", async () => {
    const storage = {
      ...memoryStorage(),
      setItem: () => {
        throw new Error("Storage quota exceeded");
      },
    };
    const { api } = createMockProjectsApi({ storage });
    await expect(api.create(input)).rejects.toThrow("Storage quota exceeded");
    expect((await api.loadWorkspace()).projects).toEqual([]);
  });

  test("persists email configuration and content-language policy together", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const configured = createProjectInputSchema.parse({
      ...input,
      authentication: "strong_verification" as const,
      emailUpdates: "ask" as const,
      contact: {
        organizationSlug: "civic-tomorrow",
        email: "contact@example.org",
      },
      languageSettings: {
        targetLanguageCodes: ["fr" as const],
        dynamicTranslationEnabled: false,
      },
      contentLocalizations: [
        {
          languageCode: "fr" as const,
          projectTitle: "Un projet citoyen",
          body: "Un projet porté par la communauté.",
        },
      ],
    });
    expect((await api.create(configured)).success).toBe(true);
    const reloaded = createMockProjectsApi({ storage });
    expect((await reloaded.api.loadWorkspace()).projects).toMatchObject([
      configured,
    ]);
  });

  test("invalid prerequisites never write partial project settings", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    await expect(
      api.create({ ...input, emailUpdates: "ask" }),
    ).rejects.toThrow();
    expect((await api.loadWorkspace()).projects).toEqual([]);
    expect(storage.getItem(mockProjectsStorageKey)).toBeNull();
  });

  test("keeps separate project emails for the same affiliated organisation", async () => {
    const { api } = createMockProjectsApi({ storage: memoryStorage() });
    for (const projectSlug of ["riverside", "transport"]) {
      await api.create(
        createProjectInputSchema.parse({
          ...input,
          projectSlug,
          contact: {
            organizationSlug: "civic-tomorrow",
            email: `${projectSlug}@example.org`,
          },
        }),
      );
    }
    expect(
      (await api.loadWorkspace()).projects.map(
        (project) => project.contact?.email,
      ),
    ).toEqual(["riverside@example.org", "transport@example.org"]);
  });

  test("public credits and contact affiliation do not grant project management", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const options = await api.getCreationOptions();
    expect(
      options.organizations.some(
        (org) => org.organizationSlug === "riverside-trust",
      ),
    ).toBe(false);
    expect(
      options.publicOrganizations.some(
        (org) => org.organizationSlug === "riverside-trust",
      ),
    ).toBe(true);
    const configured = createProjectInputSchema.parse({
      ...input,
      contact: {
        organizationSlug: "riverside-trust",
        email: "team@example.org",
      },
      attributions: [
        {
          source: "organization",
          role: "project_owner",
          organizationSlug: "riverside-trust",
        },
        {
          source: "external",
          role: "sponsor",
          displayName: "Local Foundation",
          defaultLanguageCode: "en",
        },
      ],
    });
    expect((await api.create(configured)).success).toBe(true);
    const reloaded = createMockProjectsApi({ storage });
    expect((await reloaded.api.loadWorkspace()).projects).toMatchObject([
      {
        ...configured,
        ownerOrganizationSlugs: ["civic-tomorrow"],
        referencedOrganizations: [{ organizationSlug: "riverside-trust" }],
      },
    ]);
    expect(
      await api.create({
        ...input,
        projectSlug: "unauthorized",
        ownerOrganizationSlugs: ["riverside-trust"],
      }),
    ).toEqual({ success: false, reason: "organization_not_allowed" });
  });

  test("a manager can create for a listed organization but cannot transfer its project or create for the unlisted personal organization", async ({
    onTestFinished,
  }) => {
    const workspace = createOrganizationWorkspace();
    onTestFinished(() => {
      workspace.dispose();
    });
    const { api } = createMockProjectsApi({
      storage: memoryStorage(),
      readOrganizations: () => workspace,
    });
    expect(
      await api.create({
        ...input,
        ownerOrganizationSlugs: ["personal-organization"],
      }),
    ).toEqual({ success: false, reason: "organization_not_allowed" });
    const result = await api.create({
      ...input,
      ownerOrganizationSlugs: ["riverside-trust"],
    });
    if (!result.success)
      throw new Error("Expected manager to create the project");
    expect(
      await api.updateProjectSettings({
        ...result.project,
        ownerOrganizationSlugs: ["civic-tomorrow"],
      }),
    ).toBeUndefined();
    expect(
      (await api.loadWorkspace()).projects[0].ownerOrganizationSlugs,
    ).toEqual(["riverside-trust"]);
  });

  test("a delayed owner lookup and project creation cannot use a replacement account", async ({
    onTestFinished,
  }) => {
    const first = createOrganizationWorkspace();
    const second = createOrganizationWorkspace();
    onTestFinished(() => {
      first.dispose();
      second.dispose();
    });
    let active = first;
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({
      storage,
      readOrganizations: () => active,
      delayMs: 1,
    });
    const options = api.getCreationOptions();
    const creating = api.create(input);
    active = second;
    expect(await options).toMatchObject({
      organizations: [],
      defaultOwnerOrganizationSlug: undefined,
    });
    expect(await creating).toEqual({
      success: false,
      reason: "organization_not_allowed",
    });
    expect(storage.getItem(mockProjectsStorageKey)).toBeNull();
  });

  test.each(["credit", "contact"])(
    "rejects unknown %s organisations before persisting",
    async (kind) => {
      const storage = memoryStorage();
      const { api } = createMockProjectsApi({ storage });
      const configured = createProjectInputSchema.parse({
        ...input,
        attributions:
          kind === "credit"
            ? [
                {
                  source: "organization",
                  role: "partner",
                  organizationSlug: "unknown",
                },
              ]
            : [],
        contact:
          kind === "contact"
            ? { organizationSlug: "unknown", email: "team@example.org" }
            : undefined,
      });
      expect(await api.create(configured)).toEqual({
        success: false,
        reason: "organization_not_allowed",
      });
      expect(storage.getItem(mockProjectsStorageKey)).toBeNull();
    },
  );

  test.each(["credit", "contact"])(
    "rejects stored %s affiliations without a matching organisation identity",
    async (kind) => {
      const storage = memoryStorage();
      const { api } = createMockProjectsApi({ storage });
      const result = await api.create(
        createProjectInputSchema.parse({
          ...input,
          contact:
            kind === "contact"
              ? {
                  organizationSlug: "riverside-trust",
                  email: "team@example.org",
                }
              : undefined,
          attributions:
            kind === "credit"
              ? [
                  {
                    source: "organization",
                    role: "partner",
                    organizationSlug: "riverside-trust",
                  },
                ]
              : [],
        }),
      );
      if (!result.success) throw new Error("Expected fixture creation");
      storage.setItem(
        mockProjectsStorageKey,
        JSON.stringify({
          version: 3,
          projects: [{ ...result.project, referencedOrganizations: [] }],
        }),
      );
      await expect(api.loadWorkspace()).rejects.toThrow("saved identities");
    },
  );

  test("reads older v3 contacts using owner identities when public reference metadata is absent", async () => {
    const storage = memoryStorage();
    const { api } = createMockProjectsApi({ storage });
    const result = await api.create(
      createProjectInputSchema.parse({
        ...input,
        contact: {
          organizationSlug: "civic-tomorrow",
          email: "team@example.org",
        },
      }),
    );
    if (!result.success) throw new Error("Expected fixture creation");
    storage.setItem(
      mockProjectsStorageKey,
      JSON.stringify({
        version: 3,
        projects: [
          {
            ...result.project,
            body: "Keep <strong>literal</strong> & visible",
            referencedOrganizations: undefined,
            attributions: undefined,
          },
        ],
      }),
    );
    expect((await api.loadWorkspace()).projects).toMatchObject([
      {
        body: "Keep &lt;strong&gt;literal&lt;/strong&gt; &amp; visible",
        contact: {
          organizationSlug: "civic-tomorrow",
          email: "team@example.org",
        },
        referencedOrganizations: [],
        attributions: [],
      },
    ]);
  });

  test("leaves older mock data untouched instead of guessing its language meaning", async () => {
    const storage = memoryStorage();
    storage.setItem("agora:mock-projects:v1", "older mock data");
    storage.setItem("agora:mock-projects:v2", "older authentication aliases");
    const { api, reset } = createMockProjectsApi({ storage });
    expect((await api.loadWorkspace()).projects).toEqual([]);
    await api.create(input);
    reset();
    expect(storage.getItem("agora:mock-projects:v1")).toBe("older mock data");
    expect(storage.getItem("agora:mock-projects:v2")).toBe(
      "older authentication aliases",
    );
  });

  test("reset affects only this mock's storage key", async () => {
    const storage = memoryStorage();
    storage.setItem("other-feature", "preserve me");
    const { api, reset } = createMockProjectsApi({ storage });
    await api.create(input);
    reset();
    expect((await api.loadWorkspace()).projects).toEqual([]);
    expect(storage.getItem("other-feature")).toBe("preserve me");
  });
});
