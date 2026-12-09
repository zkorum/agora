import { z } from "zod";

import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
import { createMockResponse } from "#lib/api/mock-response.js";
import * as m from "#lib/paraglide/messages.js";
import {
  type ConversationSettings,
  defaultResultInputMode,
  initialConversationSettings,
  linkedParticipationSettings,
} from "$logic/agora/conversation-settings.js";
import {
  eligibleLinkedSources,
  linkedConversationSchema,
  type LinkedConversationType,
  selectLinkedConversation,
} from "$logic/agora/linked-conversation.js";
import {
  hasUniqueRankingSources,
  pluralVotingMappingIds,
  type RankingConfig,
  rankingSourceChoices,
  rankingSourceKey,
} from "$logic/agora/plural-voting.js";
import type { PolisAnalysis } from "$logic/agora/polis-analysis.js";
import { encodePlainText } from "$logic/agora/prioritization-item.js";
import {
  initialConversationOrder,
  orderAfterLink,
  projectConversationOrderSchema,
  validProjectConversationOrder,
} from "$logic/agora/project-conversation-order.js";
import {
  type CreateProjectInput,
  createProjectInputSchema,
  createProjectSlug,
  type ProjectOrganization,
  projectOrganizationSchema,
  projectPublicOrganizationChoices,
  projectReferenceSlugs,
  projectSlugSchema,
  type WorkspaceProject,
  workspaceProjectSchema,
} from "$logic/agora/project-creation.js";
import {
  projectHeaderBackgroundChangeSchema,
  projectHeaderBackgroundImageSrcSchema,
} from "$logic/agora/project-header-background.js";
import { createProjectSurveyExample } from "$logic/agora/project-survey-examples.js";

import { mergePrioritizationItemContent } from "../../../../../../shared/src/prioritizationItemContent.js";
import {
  finalizeSurveyEdit,
  type ProjectSurvey,
  projectSurveySchema,
  sameSurvey,
} from "../../../../../../shared/src/projectSurvey.js";
import {
  applyPublishedEditorSettings,
  canApplyPublishedSetup,
  closeMockActivity,
  conversationSeeds,
  conversationSetupSchema,
  type CreatedProjectConversation,
  createdProjectConversationSchema,
  hasSwitchableClosedResult,
  linkedConversationSetupSchema,
  normalizePublishedEdit,
  selectPublicComparisonItemAuthors,
  updateCreatedConversationSchema,
} from "../conversation-setup.js";
import { projectLinkedConversationSources } from "../linked-conversation-sources.js";
import type { OrganizationWorkspace } from "../organization-workspace.js";
import {
  type ConversationExportRequester,
  conversationOrderSource,
  type CreateProjectResult,
  projectActivityStatusCounts,
  type ProjectConversationDraft,
  projectConversationDraftInputSchema,
  projectConversationDraftSchema,
  projectConversationOrderSources,
  type ProjectCreationOptions,
  type ProjectsApi,
  type ProjectWorkspaceSnapshot,
  saveConversationDraftSettingsSchema,
  saveConversationDraftSetupSchema,
  type SaveConversationOrderResult,
  setProjectDirectoryVisibilityInputSchema,
  type WorkspaceDeletionTarget,
} from "../projects.js";
import {
  createDemoConversationExports,
  demoExportHistorySchema,
  type DemoExportStore,
} from "./conversation-exports.js";
import { duplicateConversationDraft } from "./duplicate-conversation.js";
import { prepareLinkedPublication } from "./linked-publication.js";
import {
  civicTomorrowOrganization,
  riversideTrustOrganization,
} from "./organization-fixtures.js";
import {
  sampleGatheringResponses,
  sampleGatheringSetup,
} from "./sample-gathering-activity.js";
import {
  sampleMappingParticipation,
  sampleMappingSurvey,
  samplePolisAnalysis,
} from "./sample-polis-analysis.js";
import {
  legacySampleQvActivity,
  sampleComparisonBylineRestorer,
  samplePrioritizationActivities,
  withLegacyComparisonSurvey,
  withRiversideQvSurveyQuestions,
} from "./sample-prioritization-activities.js";
import { createSamplePrioritizationAnalysis } from "./sample-prioritization-analysis.js";

export const mockProjectsStorageKey = "agora:mock-projects:v3";

const fixtureOrganizations = [
  civicTomorrowOrganization,
  projectOrganizationSchema.parse({
    organizationSlug: "agora",
    name: "Agora",
    initials: "A",
  }),
];
const legacyProjectFields = z.looseObject({
  isPublished: z.boolean().optional(),
  previewSurveyCompleted: z.literal(true).optional(),
});
const storedProjectSchema = z.preprocess((value) => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("isPublished" in value || "previewSurveyCompleted" in value)
  )
    return value;
  const old = legacyProjectFields.safeParse(value);
  if (!old.success) return value;
  const { isPublished, ...project } = old.data;
  // Preview sessions no longer belong to a stored project.
  delete project.previewSurveyCompleted;
  if (isPublished === undefined) return project;
  return {
    ...project,
    directoryVisibility:
      project.directoryVisibility ?? (isPublished ? "listed" : "unlisted"),
  };
}, workspaceProjectSchema);

const storedProjectsSchema = z
  .object({
    version: z.literal(3),
    bodyFormat: z.literal("html"),
    itemFormat: z.literal("html"),
    projects: z.array(storedProjectSchema),
    // History and bookmarks use the slug. Never assign a retired identity to a new project.
    deletedProjectIdsBySlug: z
      .record(projectSlugSchema, workspaceProjectSchema.shape.projectId)
      .default({}),
    drafts: z.array(projectConversationDraftSchema).default([]),
    conversations: z.array(createdProjectConversationSchema).default([]),
    // Older histories did not identify a requester; never adopt them for a new one.
    conversationExports: z
      .unknown()
      .optional()
      .transform(() => undefined),
    conversationExportsByUserId: z
      .record(z.uuid(), z.record(z.uuid(), demoExportHistorySchema))
      .optional(),
    conversationOrders: z
      .record(projectSlugSchema, projectConversationOrderSchema)
      .default({}),
    // Absent in older tabs before provisioning; null when explicitly deleted.
    defaultProjectSlug: projectSlugSchema.nullish(),
    prioritizationExamplesAdded: z.literal(true).optional(),
    qvExampleTallyIdentified: z.literal(true).optional(),
    qvSurveyQuestionsSeeded: z.literal(true).optional(),
    qvMappingCaptureIdentified: z.literal(true).optional(),
    comparisonExampleBylinesAdded: z.literal(true).optional(),
    // Older tabs used this marker for an earlier set of sample surveys.
    comparisonExampleSurveyAdded: z.literal(true).optional(),
    comparisonActivitySurveysAdded: z.literal(true).optional(),
    polisExampleConversationId: z.uuid().nullish(),
    mappingExampleSurveyAdded: z.literal(true).optional(),
    gatheringExampleConversationId: z.uuid().nullish(),
    gatheringExampleSurveyAdded: z.literal(true).optional(),
  })
  .strict()
  .superRefine(
    (
      {
        projects,
        deletedProjectIdsBySlug,
        drafts,
        conversations,
        conversationOrders,
        defaultProjectSlug,
        polisExampleConversationId,
        gatheringExampleConversationId,
      },
      context,
    ) => {
      const slugs = new Set(projects.map((project) => project.projectSlug));
      if (
        slugs.size !== projects.length ||
        Object.keys(deletedProjectIdsBySlug).some((slug) => slugs.has(slug))
      ) {
        context.addIssue({
          code: "custom",
          message: "Duplicate stored project slugs",
        });
      }
      const ids = [
        ...projects.map((project) => project.projectId),
        ...Object.values(deletedProjectIdsBySlug),
      ];
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: "custom",
          message: "Duplicate stored project IDs",
        });
      }
      if (defaultProjectSlug && !slugs.has(defaultProjectSlug)) {
        context.addIssue({
          code: "custom",
          path: ["defaultProjectSlug"],
          message: "The default project must exist",
        });
      }
      const activities = [...drafts, ...conversations];
      const byProject = new Map<
        string,
        ReturnType<typeof conversationOrderSource>[]
      >();
      for (const activity of activities) {
        if (!Object.hasOwn(conversationOrders, activity.projectSlug)) continue;
        const row = conversationOrderSource(activity);
        const members = byProject.get(activity.projectSlug);
        if (members) members.push(row);
        else byProject.set(activity.projectSlug, [row]);
      }
      for (const [slug, order] of Object.entries(conversationOrders)) {
        if (
          !slugs.has(slug) ||
          !validProjectConversationOrder({
            ids: order.ids,
            sources: byProject.get(slug) ?? [],
          })
        )
          context.addIssue({
            code: "custom",
            path: ["conversationOrders", slug],
            message:
              "Order must contain each project activity after its linked source",
          });
      }
      for (const [key, exampleId, type] of [
        ["polisExampleConversationId", polisExampleConversationId, "polis"],
        [
          "gatheringExampleConversationId",
          gatheringExampleConversationId,
          "gathering",
        ],
      ] as const) {
        if (
          exampleId &&
          !conversations.some(
            ({ id, projectSlug, setup }) =>
              id === exampleId &&
              projectSlug === defaultProjectSlug &&
              setup.conversationType === type,
          )
        ) {
          context.addIssue({
            code: "custom",
            path: [key],
            message:
              "Sample responses must belong to the corresponding activity in the default project",
          });
        }
      }
      if (
        new Set(activities.map(({ id }) => id)).size !== activities.length ||
        activities.some(({ projectSlug }) => !slugs.has(projectSlug))
      ) {
        context.addIssue({
          code: "custom",
          message:
            "Drafts and created activities must have unique IDs and existing projects",
        });
      }
    },
  );

type StoredProjects = z.infer<typeof storedProjectsSchema>;

function sameProjectOwners({
  project,
  ownerSlugs,
}: {
  project: WorkspaceProject;
  ownerSlugs: readonly string[];
}) {
  return (
    project.ownerOrganizationSlugs.length === ownerSlugs.length &&
    project.ownerOrganizationSlugs.every((slug) => ownerSlugs.includes(slug))
  );
}

function matchesDeletionConfirmation({
  target,
  project,
  stored,
}: {
  target: WorkspaceDeletionTarget;
  project: WorkspaceProject;
  stored: StoredProjects;
}) {
  const { projectSlug } = project;
  if (target.kind === "conversation") {
    const matchesId = (
      row: ProjectConversationDraft | CreatedProjectConversation,
    ) => row.projectSlug === projectSlug && row.id === target.conversationId;
    return target.expectedStatus === "draft"
      ? stored.drafts.some(matchesId)
      : stored.conversations.some(
          (row) => matchesId(row) && row.status === target.expectedStatus,
        );
  }
  const counts = projectActivityStatusCounts({ ...stored, projectSlug });
  const expected = target.expectedActivityCounts;
  return (
    counts.open === expected.open &&
    counts.closed === expected.closed &&
    counts.drafts === expected.drafts &&
    sameProjectOwners({
      project,
      ownerSlugs: target.expectedOwnerOrganizationSlugs,
    })
  );
}

function removeStoredActivities({
  stored,
  ids,
}: {
  stored: StoredProjects;
  ids: ReadonlySet<string>;
}) {
  stored.drafts = stored.drafts.filter(({ id }) => !ids.has(id));
  stored.conversations = stored.conversations.filter(({ id }) => !ids.has(id));
  if (
    stored.polisExampleConversationId &&
    ids.has(stored.polisExampleConversationId)
  )
    stored.polisExampleConversationId = null;
  if (
    stored.gatheringExampleConversationId &&
    ids.has(stored.gatheringExampleConversationId)
  )
    stored.gatheringExampleConversationId = null;
  const exportsByUser = stored.conversationExportsByUserId;
  if (!exportsByUser) return;
  for (const [userId, history] of Object.entries(exportsByUser)) {
    exportsByUser[userId] = Object.fromEntries(
      Object.entries(history).filter(([id]) => !ids.has(id)),
    );
  }
}

function closeSelectedMappings({
  conversations,
  projectSlug,
  config,
  previousConfig,
  linkedSourceId,
  closeMappingIds = [],
}: {
  conversations: CreatedProjectConversation[];
  projectSlug: string;
  config: RankingConfig | undefined;
  previousConfig?: RankingConfig;
  linkedSourceId?: string;
  closeMappingIds?: string[];
}) {
  if (!closeMappingIds.length) return conversations;
  if (
    !config?.enabled ||
    JSON.stringify(previousConfig) === JSON.stringify(config)
  )
    return undefined;
  const configured = new Set(
    pluralVotingMappingIds({ config, linkedSourceId }),
  );
  const selected = new Set(closeMappingIds.map((id) => id.toLowerCase()));
  if ([...selected].some((id) => !configured.has(id))) return undefined;
  return conversations.map((row) =>
    row.projectSlug === projectSlug &&
    row.setup.conversationType === "polis" &&
    row.status === "open" &&
    selected.has(row.id.toLowerCase())
      ? closeMockActivity(row)
      : row,
  );
}

/** Recheck newly selected sources against this project's current records.
 * A previously configured source can become unavailable; unrelated edits
 * must not silently drop it or prevent the facilitator from removing it. */
function acceptsRankingSources({
  stored,
  linkedSourceId,
  projectSlug,
  activitySurvey,
  config,
  previous,
}: {
  stored: StoredProjects;
  linkedSourceId: string | undefined;
  projectSlug: string;
  activitySurvey: ProjectSurvey | undefined;
  config: RankingConfig | undefined;
  previous?: RankingConfig;
}) {
  if (!config?.options.length) return true;
  if (!hasUniqueRankingSources(config)) return false;
  const choices = rankingSourceChoices({
    linkedSourceId,
    projectSurvey: stored.projects.find((p) => p.projectSlug === projectSlug)
      ?.survey,
    activitySurvey,
    projectSources: [
      ...stored.conversations
        .filter((row) => row.projectSlug === projectSlug)
        .map((row) => ({
          id: row.id,
          title: row.setup.title,
          conversationType: row.setup.conversationType,
          activitySurvey: row.settings?.activitySurvey,
        })),
      ...stored.drafts
        .filter((row) => row.projectSlug === projectSlug)
        .map((row) => ({
          id: row.id,
          title: row.editorSettings?.title ?? "",
          conversationType: row.conversationType,
          activitySurvey: row.editorSettings?.settings?.activitySurvey,
        })),
    ],
  });
  const eligible = new Set(
    choices.map(({ source }) => rankingSourceKey(source)),
  );
  const previousById = new Map(
    previous?.options.map((option) => [option.id, option]),
  );
  return config.options.every((option) => {
    const retained = new Set(
      previousById.get(option.id)?.sources.map(rankingSourceKey),
    );
    return option.sources.every(
      (source) =>
        eligible.has(rankingSourceKey(source)) ||
        retained.has(rankingSourceKey(source)),
    );
  });
}

function exportEligibility({
  conversation,
  analysis,
}: {
  conversation: CreatedProjectConversation | undefined;
  analysis: PolisAnalysis | undefined;
}): ReturnType<DemoExportStore["eligibility"]> {
  if (!conversation) return "conversation_not_found";
  if (conversation.setup.conversationType !== "polis")
    return "unsupported_conversation_type";
  return conversation.setup.seedOpinions.length ||
    analysis?.current.opinions.length
    ? "eligible"
    : "no_opinions";
}

function storedOrder({
  stored,
  projectSlug,
}: {
  stored: StoredProjects;
  projectSlug: string;
}) {
  return Object.hasOwn(stored.conversationOrders, projectSlug)
    ? stored.conversationOrders[projectSlug]
    : initialConversationOrder(
        projectConversationOrderSources({ ...stored, projectSlug }),
      );
}
function ordersAfterLink({
  stored,
  draft,
  sourceId,
}: {
  stored: StoredProjects;
  draft: ProjectConversationDraft;
  sourceId: string | undefined;
}) {
  const projectSlug = draft.projectSlug;
  const order = storedOrder({ stored, projectSlug });
  const next = orderAfterLink({
    order,
    id: draft.id,
    sourceId,
    previousSourceId: draft.editorSettings?.linkedConversation?.sourceId,
    sources: projectConversationOrderSources({ ...stored, projectSlug }),
  });
  return { ...stored.conversationOrders, [projectSlug]: next };
}

const legacyProjectBodySchema = z.looseObject({
  body: z.string(),
  contentLocalizations: z.array(z.looseObject({ body: z.string() })),
});
const legacyStoredBodiesSchema = z.looseObject({
  version: z.literal(3),
  bodyFormat: z.undefined().optional(),
  projects: z.array(legacyProjectBodySchema),
});

const legacyItemStore = z.looseObject({
  version: z.literal(3),
  itemFormat: z.undefined().optional(),
  conversations: z.array(z.looseObject({ setup: z.unknown() })).optional(),
});
const legacyItems = z.discriminatedUnion("prioritizationType", [
  z.looseObject({
    conversationType: z.literal("prioritizing"),
    prioritizationType: z.literal("qv"),
    seedStatements: z.array(
      z.strictObject({ title: z.string(), description: z.string().optional() }),
    ),
  }),
  z.looseObject({
    conversationType: z.literal("prioritizing"),
    prioritizationType: z.literal("comparisons"),
    seedOpinions: z.array(z.string()),
  }),
]);

function migrateStoredItems(value: unknown): unknown {
  const legacy = legacyItemStore.safeParse(value);
  if (!legacy.success) return value;
  return {
    ...legacy.data,
    itemFormat: "html",
    conversations: legacy.data.conversations?.map((record) => {
      const parsed = legacyItems.safeParse(record.setup);
      if (!parsed.success) return record;
      const setup = parsed.data;
      if (setup.prioritizationType === "comparisons")
        return {
          ...record,
          setup: {
            ...setup,
            seedOpinions: setup.seedOpinions.map(encodePlainText),
          },
        };
      return {
        ...record,
        setup: {
          ...setup,
          seedStatements: setup.seedStatements.map(
            ({ title, description }) => ({
              content: mergePrioritizationItemContent({
                title: encodePlainText(title),
                bodyHtml: description
                  ? `<p>${encodePlainText(description)}</p>`
                  : null,
              }).content,
            }),
          ),
        },
      };
    }),
  };
}

function decodeStoredProjects(
  value: unknown,
): z.infer<typeof storedProjectsSchema> {
  const withItems = migrateStoredItems(value);
  const legacy = legacyStoredBodiesSchema.safeParse(withItems);
  if (!legacy.success) return storedProjectsSchema.parse(withItems);

  return storedProjectsSchema.parse({
    ...legacy.data,
    bodyFormat: "html",
    projects: legacy.data.projects.map((project) => ({
      ...project,
      body: encodePlainText(project.body),
      contentLocalizations: project.contentLocalizations.map(
        (localization) => ({
          ...localization,
          body: encodePlainText(localization.body),
        }),
      ),
    })),
  });
}

// Old snapshots didn't record unchecked responses. Capture a baseline once,
// without changing their selection or generating anything on workspace load.
function initializeMappingResponseBaselines({
  stored,
  participants,
}: {
  stored: StoredProjects;
  participants: ProjectWorkspaceSnapshot["gatheringParticipantResponsesByConversationId"];
}) {
  let published: Map<string, CreatedProjectConversation> | undefined;
  let updated = false;
  for (const draft of stored.drafts) {
    const link = draft.editorSettings?.linkedConversation;
    if (
      draft.conversationType !== "polis" ||
      !link ||
      link.seenResponseIds !== undefined ||
      (link.mappingInputMode === "ongoing" && link.mappingGeneration)
    )
      continue;
    published ??= new Map(stored.conversations.map((row) => [row.id, row]));
    const source = published.get(link.sourceId);
    if (
      source &&
      (source.projectSlug !== draft.projectSlug ||
        source.setup.conversationType !== "gathering")
    )
      continue;
    const seen = new Set(source?.seedIds);
    if (source)
      for (const row of participants?.get(source.id) ?? [])
        seen.add(row.responseSlugId);
    link.seenResponseIds = [...seen];
    updated = true;
  }
  return updated;
}

// Existing overrides may outlive a project's contact. Editing a title or
// disabling updates must still work; enabling them or publishing needs a contact.
function canSaveEmailOverride({
  projects,
  projectSlug,
  settings,
  previous,
}: {
  projects: readonly WorkspaceProject[];
  projectSlug: string;
  settings: ConversationSettings | undefined;
  previous?: ConversationSettings;
}): boolean {
  return (
    settings?.emailUpdates !== "ask" ||
    previous?.emailUpdates === "ask" ||
    projects.some(
      (project) =>
        project.projectSlug === projectSlug &&
        project.contact?.email !== undefined,
    )
  );
}

const optionalSurveySchema = projectSurveySchema.optional();

function resolveProjectOrganizations({
  input,
  organizations,
  publicOrganizations,
}: {
  input: Pick<
    CreateProjectInput,
    "ownerOrganizationSlugs" | "contact" | "attributions"
  >;
  organizations: readonly ProjectOrganization[];
  publicOrganizations: readonly ProjectOrganization[];
}) {
  const ownerOrganizations = input.ownerOrganizationSlugs.flatMap((slug) => {
    const organization = organizations.find(
      (item) => item.organizationSlug === slug,
    );
    return organization === undefined ? [] : [organization];
  });
  if (ownerOrganizations.length !== input.ownerOrganizationSlugs.length)
    return undefined;
  const referenceSlugs = new Set(projectReferenceSlugs(input));
  const referencedOrganizations = publicOrganizations.filter((organization) =>
    referenceSlugs.has(organization.organizationSlug),
  );
  if (referenceSlugs.size !== referencedOrganizations.length) return undefined;
  return { ownerOrganizations, referencedOrganizations };
}

function encodeBackgroundImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = projectHeaderBackgroundImageSrcSchema.safeParse(
        reader.result,
      );
      if (result.success) resolve(result.data);
      else reject(result.error);
    };
    reader.onerror = () => {
      reject(new Error("Could not read background image"));
    };
    reader.readAsDataURL(file);
  });
}

interface StarterOptions {
  now: () => Date;
  newId: () => string;
  personalWorkspace?: { organizationName: string; projectTitle: string };
}

function nextProjectId({ projects, deletedProjectIdsBySlug }: StoredProjects) {
  const maxActiveId = projects.reduce(
    (max, item) => Math.max(max, item.projectId),
    0,
  );
  return (
    Object.values(deletedProjectIdsBySlug).reduce(
      (max, id) => Math.max(max, id),
      maxActiveId,
    ) + 1
  );
}

function starterFixtures({ now, newId, personalWorkspace }: StarterOptions) {
  const personalOrganization = personalWorkspace
    ? projectOrganizationSchema.parse({
        organizationSlug: "personal-organization",
        name: personalWorkspace.organizationName,
        initials: "P",
      })
    : undefined;
  const empty = () =>
    storedProjectsSchema.parse({
      version: 3,
      bodyFormat: "html",
      itemFormat: "html",
      projects: [],
    });
  const withDefaultProject = (stored: z.infer<typeof storedProjectsSchema>) => {
    if (
      !personalWorkspace ||
      !personalOrganization ||
      stored.defaultProjectSlug !== undefined
    )
      return stored;

    const projectId = nextProjectId(stored);
    const projectSlug = createProjectSlug({
      title: "My project",
      uniquePart: newId(),
    });
    const project = {
      projectId,
      projectSlug,
      projectTitle: personalWorkspace.projectTitle,
      body: "",
      createdAt: now().toISOString(),
      ownerOrganizationSlugs: [personalOrganization.organizationSlug],
      ownerOrganizations: [personalOrganization],
      referencedOrganizations: [
        personalOrganization,
        civicTomorrowOrganization,
      ],
      attributions: [
        {
          source: "organization",
          role: "project_owner",
          organizationSlug: personalOrganization.organizationSlug,
        },
        {
          source: "organization",
          role: "partner",
          organizationSlug: civicTomorrowOrganization.organizationSlug,
        },
        {
          source: "external",
          role: "sponsor",
          displayName: "Neighbourhood Greening Fund",
          defaultLanguageCode: "en",
        },
      ],
      authentication: "guest",
      emailUpdates: "off",
      languageSettings: {
        dynamicTranslationEnabled: false,
        targetLanguageCodes: [],
      },
      contentLocalizations: [],
    } satisfies z.input<typeof workspaceProjectSchema>;
    return storedProjectsSchema.parse({
      ...stored,
      defaultProjectSlug: projectSlug,
      projects: [project, ...stored.projects],
    });
  };
  // Only the example's identity belongs in session storage. Its historical
  // results are read-only and shared by reloads of this mock adapter.
  let exampleAnalysis: ReturnType<typeof samplePolisAnalysis> | undefined;
  const getExampleAnalysis = () => (exampleAnalysis ??= samplePolisAnalysis());
  function withStarterActivities(stored: z.infer<typeof storedProjectsSchema>) {
    const workspace = withDefaultProject(stored);
    const projectSlug = workspace.defaultProjectSlug;
    if (!personalWorkspace || !projectSlug) return workspace;
    if (
      workspace.prioritizationExamplesAdded &&
      workspace.qvExampleTallyIdentified &&
      workspace.qvSurveyQuestionsSeeded &&
      workspace.qvMappingCaptureIdentified &&
      workspace.comparisonExampleBylinesAdded &&
      workspace.comparisonActivitySurveysAdded &&
      workspace.mappingExampleSurveyAdded &&
      workspace.gatheringExampleSurveyAdded &&
      workspace.polisExampleConversationId !== undefined &&
      workspace.gatheringExampleConversationId !== undefined
    )
      return workspace;
    const createdAt = now().toISOString();
    const conversations = [...workspace.conversations];
    let polisExampleConversationId = workspace.polisExampleConversationId;
    if (polisExampleConversationId === undefined) {
      polisExampleConversationId = newId();
      const seeds = getExampleAnalysis().current.opinions.filter(
        (opinion) => opinion.identity.kind === "seed",
      );
      conversations.unshift({
        id: polisExampleConversationId,
        projectSlug,
        createdAt,
        revision: 0,
        status: "open",
        settings: { preferredOpinionGroupCount: 3 },
        publicPolisModerationHistory: [
          { id: "sample-buses", text: m.demo_buses() },
        ],
        seedIds: seeds.map((opinion) => opinion.id),
        setup: {
          conversationType: "polis",
          title: "Where do we agree on a greener neighbourhood?",
          description:
            "Residents weigh access, shade and maintenance priorities for Riverside’s high street.",
          display: "feed",
          allowNewOpinions: true,
          seedOpinions: seeds.map((opinion) => opinion.text),
        },
      });
    }
    if (!workspace.prioritizationExamplesAdded)
      conversations.push(
        ...samplePrioritizationActivities({ projectSlug, createdAt, newId }),
      );
    let gatheringExampleConversationId =
      workspace.gatheringExampleConversationId;
    if (gatheringExampleConversationId === undefined) {
      gatheringExampleConversationId = newId();
      conversations.push({
        id: gatheringExampleConversationId,
        projectSlug,
        createdAt: "2026-10-20T09:00:00.000Z",
        revision: 0,
        status: "open",
        setup: sampleGatheringSetup,
        sourceLanguageCode: "en",
        seedIds: sampleGatheringSetup.seedGatheringResponses.map(() => newId()),
      });
    }
    const restoreBylines = sampleComparisonBylineRestorer({
      projectSlug,
      conversations,
    });
    const legacyQv =
      workspace.prioritizationExamplesAdded &&
      !workspace.qvExampleTallyIdentified
        ? legacySampleQvActivity({
            projectSlug,
            conversations,
          })
        : undefined;
    const seededConversations = conversations.map((activity) => {
      if (activity === legacyQv && !activity.sampleQvSeedIds) {
        const row = { ...activity, sampleQvSeedIds: activity.seedIds };
        return workspace.qvSurveyQuestionsSeeded
          ? row
          : withRiversideQvSurveyQuestions(row);
      }
      if (
        activity.projectSlug === projectSlug &&
        activity.setup.conversationType === "prioritizing"
      ) {
        const row = workspace.comparisonExampleBylinesAdded
          ? activity
          : restoreBylines(activity);
        if (!workspace.qvSurveyQuestionsSeeded && row.sampleQvSeedIds)
          return withRiversideQvSurveyQuestions(row);
        return workspace.comparisonActivitySurveysAdded
          ? row
          : withLegacyComparisonSurvey(row);
      }
      // Both a new example and an untouched pre-survey example start at
      // revision zero without settings. Never restore a facilitator's removed survey.
      if (
        !workspace.gatheringExampleSurveyAdded &&
        activity.id === gatheringExampleConversationId &&
        activity.revision === 0 &&
        activity.status === "open" &&
        !activity.settings
      )
        return {
          ...activity,
          settings: {
            activitySurvey: {
              questions: [createProjectSurveyExample("location")],
            },
          },
        };
      if (
        activity.id !== polisExampleConversationId ||
        workspace.mappingExampleSurveyAdded
      )
        return activity;
      // Older Mapping examples only had these questions in the report.
      const savedQuestions = activity.settings?.activitySurvey?.questions ?? [];
      const savedIds = new Set(savedQuestions.map((question) => question.id));
      const originalQuestions = sampleMappingSurvey().questions.filter(
        (question) => !savedIds.has(question.id),
      );
      return {
        ...activity,
        revision: workspace.polisExampleConversationId
          ? activity.revision + 1
          : activity.revision,
        settings: {
          ...activity.settings,
          activitySurvey: {
            questions: [...originalQuestions, ...savedQuestions],
          },
        },
      };
    });
    return storedProjectsSchema.parse({
      ...workspace,
      conversations: seededConversations.map((row) =>
        row.sampleQvSeedIds &&
        row.projectSlug === projectSlug &&
        !row.sampleQvMappingId &&
        polisExampleConversationId
          ? { ...row, sampleQvMappingId: polisExampleConversationId }
          : row,
      ),
      mappingExampleSurveyAdded: true,
      gatheringExampleSurveyAdded: true,
      polisExampleConversationId,
      gatheringExampleConversationId,
      prioritizationExamplesAdded: true,
      qvExampleTallyIdentified: true,
      qvSurveyQuestionsSeeded: true,
      qvMappingCaptureIdentified: true,
      comparisonExampleBylinesAdded: true,
      comparisonActivitySurveysAdded: true,
    });
  }
  function workspaceSnapshot({
    projects,
    drafts,
    conversations,
    polisExampleConversationId,
    gatheringExampleConversationId,
    conversationOrders,
  }: z.infer<typeof storedProjectsSchema>): ProjectWorkspaceSnapshot {
    const participants = new Map<
      string,
      readonly GatheringParticipantResponse[]
    >();
    if (gatheringExampleConversationId)
      participants.set(
        gatheringExampleConversationId,
        sampleGatheringResponses,
      );
    for (const conversation of conversations) {
      if (conversation.copiedParticipantResponses)
        participants.set(
          conversation.id,
          conversation.copiedParticipantResponses,
        );
    }
    return {
      projects,
      conversationOrders: Object.keys(conversationOrders).length
        ? conversationOrders
        : undefined,
      drafts,
      conversations,
      gatheringParticipantResponsesByConversationId: participants.size
        ? participants
        : undefined,
      polisAnalysisByConversationId: polisExampleConversationId
        ? { [polisExampleConversationId]: getExampleAnalysis() }
        : undefined,
    };
  }
  return {
    empty,
    withStarterActivities,
    workspaceSnapshot,
    getExampleAnalysis,
  };
}

/** Rebuild the shipped examples without reading or writing a visitor's workspace. */
export function publicStarterSnapshot() {
  let sequence = 0;
  const fixtures = starterFixtures({
    now: () => new Date("2026-10-20T09:00:00.000Z"),
    newId: () =>
      `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`,
    personalWorkspace: {
      organizationName: m.project_mock_personal_organization(),
      projectTitle: m.project_mock_default_project(),
    },
  });
  return fixtures.workspaceSnapshot(
    fixtures.withStarterActivities(fixtures.empty()),
  );
}

export function createMockProjectsApi({
  storage,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
  delayMs = 0,
  personalWorkspace,
  readOrganizations,
}: Partial<StarterOptions> & {
  readOrganizations?: () => OrganizationWorkspace | undefined;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  delayMs?: number;
}): { api: ProjectsApi; reset: () => ProjectWorkspaceSnapshot } {
  const mockResponse = createMockResponse({ delayMs });
  const {
    empty,
    withStarterActivities,
    workspaceSnapshot,
    getExampleAnalysis,
  } = starterFixtures({ now, newId, personalWorkspace });
  const publicOrganizations = [
    ...fixtureOrganizations,
    riversideTrustOrganization,
  ];
  function creationOptions(
    owner: OrganizationWorkspace | undefined,
  ): ProjectCreationOptions {
    const scoped = readOrganizations
      ? owner?.projectCreationOptions
      : {
          organizations: fixtureOrganizations,
          publicOrganizations,
          defaultOwnerOrganizationSlug:
            fixtureOrganizations.at(0)?.organizationSlug,
        };
    const directory = new Map(
      publicOrganizations.map((org) => [org.organizationSlug, org]),
    );
    for (const org of scoped?.publicOrganizations ?? [])
      directory.set(org.organizationSlug, {
        ...directory.get(org.organizationSlug),
        ...org,
      });
    // Schema parsing copies the nested identity/brand fields; callers may edit
    // their options without changing the next form or the underlying fixtures.
    return {
      defaultOwnerOrganizationSlug: scoped?.defaultOwnerOrganizationSlug,
      organizations: projectOrganizationSchema
        .array()
        .parse(
          (scoped?.organizations ?? []).map(
            (org) => directory.get(org.organizationSlug) ?? org,
          ),
        ),
      publicOrganizations: projectOrganizationSchema
        .array()
        .parse([...directory.values()]),
    };
  }
  const read = () => {
    const saved = storage.getItem(mockProjectsStorageKey);
    return saved === null ? empty() : decodeStoredProjects(JSON.parse(saved));
  };
  const write = (data: z.infer<typeof storedProjectsSchema>) => {
    // Persist before reporting success, including for quota-limited storage.
    storage.setItem(mockProjectsStorageKey, JSON.stringify(data));
  };
  function findLinkedSource({
    snapshot,
    projectSlug,
    sourceId,
    targetId,
    targetType,
    untitled = "",
  }: {
    snapshot: ProjectWorkspaceSnapshot;
    projectSlug: string;
    sourceId: string;
    targetId: string;
    targetType: LinkedConversationType;
    untitled?: string;
  }) {
    const sources = projectLinkedConversationSources({
      ...snapshot,
      projectSlug,
      untitled,
    });
    return eligibleLinkedSources({ sources, targetId, targetType }).find(
      (row) => row.id === sourceId,
    );
  }

  const replaceProject = ({
    stored,
    project,
  }: {
    stored: z.infer<typeof storedProjectsSchema>;
    project: WorkspaceProject;
  }) => {
    write({
      ...stored,
      projects: stored.projects.map((item) =>
        item.projectId === project.projectId ? project : item,
      ),
    });
    return project;
  };

  function appendDraft({
    stored,
    draft,
  }: {
    stored: StoredProjects;
    draft: ProjectConversationDraft;
  }) {
    const participation = draft.editorSettings?.participation;
    if (
      participation?.kind === "prioritizing" &&
      participation.rankingConfig &&
      !hasUniqueRankingSources(participation.rankingConfig)
    )
      return undefined;
    if (
      stored.drafts.some(({ id }) => id === draft.id) ||
      stored.conversations.some(({ id }) => id === draft.id)
    )
      return undefined;
    const { projectSlug } = draft;
    const previous = storedOrder({ stored, projectSlug });
    write({
      ...stored,
      drafts: [draft, ...stored.drafts],
      conversationOrders: {
        ...stored.conversationOrders,
        [projectSlug]: {
          ids: [...previous.ids, draft.id],
          revision: previous.revision + 1,
        },
      },
    });
    return draft;
  }

  function updateDraft({
    stored,
    draft,
    changes,
    closeMappingIds,
  }: {
    stored: z.infer<typeof storedProjectsSchema>;
    draft: ProjectConversationDraft;
    closeMappingIds?: string[];
    changes: Pick<
      ProjectConversationDraft,
      "authoringContent" | "editorSettings"
    >;
  }) {
    const updated = { ...draft, ...changes };
    const currentParticipation = draft.editorSettings?.participation;
    const participation = updated.editorSettings?.participation;
    const config =
      participation?.kind === "prioritizing"
        ? participation.rankingConfig
        : undefined;
    const previous =
      currentParticipation?.kind === "prioritizing"
        ? currentParticipation.rankingConfig
        : undefined;
    if (
      participation?.kind === "prioritizing" &&
      !acceptsRankingSources({
        stored,
        projectSlug: draft.projectSlug,
        config,
        linkedSourceId: updated.editorSettings?.linkedConversation?.sourceId,
        activitySurvey: updated.editorSettings?.settings?.activitySurvey,
        previous,
      })
    )
      return undefined;
    const sourceId = updated.editorSettings?.linkedConversation?.sourceId;
    if (
      sourceId &&
      sourceId !== draft.editorSettings?.linkedConversation?.sourceId &&
      !findLinkedSource({
        snapshot: stored,
        projectSlug: draft.projectSlug,
        sourceId,
        targetId: draft.id,
        targetType: draft.conversationType,
      })
    )
      return undefined;
    const conversations = closeSelectedMappings({
      conversations: stored.conversations,
      projectSlug: draft.projectSlug,
      config,
      previousConfig: previous,
      linkedSourceId: sourceId,
      closeMappingIds,
    });
    if (!conversations) return undefined;
    write({
      ...stored,
      conversations,
      conversationOrders:
        sourceId !== draft.editorSettings?.linkedConversation?.sourceId
          ? ordersAfterLink({ stored, draft, sourceId })
          : stored.conversationOrders,
      drafts: stored.drafts.map((item) =>
        item.id === draft.id ? updated : item,
      ),
    });
    return updated;
  }

  // A shared preview is a separate snapshot, even if its ID matches a local activity.
  type ExportSession = ConversationExportRequester | CreatedProjectConversation;
  type HistoryKey = string | CreatedProjectConversation;
  type SessionHistories = Map<HistoryKey, DemoExportStore["history"]>;
  let sessionExportHistories = new WeakMap<ExportSession, SessionHistories>();

  function sessionExportStore({
    scope,
    key,
    eligibility,
  }: {
    scope: ExportSession;
    key: HistoryKey;
    eligibility: ReturnType<DemoExportStore["eligibility"]>;
  }): DemoExportStore {
    const history =
      eligibility === "conversation_not_found"
        ? []
        : (sessionExportHistories.get(scope)?.get(key) ?? []);
    return {
      history,
      eligibility: () => eligibility,
      prepend(record) {
        let histories = sessionExportHistories.get(scope);
        if (!histories) {
          histories = new Map<HistoryKey, DemoExportStore["history"]>();
          sessionExportHistories.set(scope, histories);
        }
        histories.set(key, [record, ...history]);
      },
    };
  }

  function canDelete({
    project,
    kind,
    owner,
  }: Parameters<ProjectsApi["canDelete"]>[0] & {
    owner: OrganizationWorkspace | undefined;
  }) {
    return (
      owner?.hasProjectCapability({
        ownerSlugs: project.ownerOrganizationSlugs,
        capability:
          kind === "project" ? "project_delete" : "conversation_delete",
      }) ?? false
    );
  }

  const api: ProjectsApi = {
    canDelete: (input) => canDelete({ ...input, owner: readOrganizations?.() }),
    deleteWorkspaceItem(target) {
      const owner = readOrganizations?.();
      return mockResponse(() => {
        if (!owner || readOrganizations?.() !== owner) return undefined;
        const stored = read();
        const { projectSlug, kind } = target;
        const project = stored.projects.find(
          (row) => row.projectSlug === projectSlug,
        );
        if (
          !project ||
          !canDelete({ project, kind, owner }) ||
          !matchesDeletionConfirmation({ target, stored, project })
        )
          return undefined;
        const order = storedOrder({ stored, projectSlug });
        if (target.kind === "project") {
          stored.deletedProjectIdsBySlug[projectSlug] = project.projectId;
          stored.projects = stored.projects.filter(
            (row) => row.projectSlug !== projectSlug,
          );
          stored.conversationOrders = Object.fromEntries(
            Object.entries(stored.conversationOrders).filter(
              ([slug]) => slug !== projectSlug,
            ),
          );
          if (stored.defaultProjectSlug === projectSlug)
            stored.defaultProjectSlug = null;
        } else {
          stored.conversationOrders[projectSlug] = {
            ids: order.ids.filter((id) => id !== target.conversationId),
            revision: order.revision + 1,
          };
        }
        removeStoredActivities({
          stored,
          ids: new Set(
            target.kind === "project" ? order.ids : [target.conversationId],
          ),
        });
        const snapshot = workspaceSnapshot(stored);
        write(stored);
        return snapshot;
      });
    },
    getConversationExports({ requester, target }) {
      if (import.meta.env.VITE_EXPORT_CONVOS_ENABLED === "false")
        return undefined;
      const conversationId =
        target.source === "preview"
          ? target.conversation.id
          : target.conversationId;
      function workspaceEligibility(stored: StoredProjects) {
        return exportEligibility({
          conversation: stored.conversations.find(
            (row) => row.id === conversationId,
          ),
          analysis:
            stored.polisExampleConversationId === conversationId
              ? getExampleAnalysis()
              : undefined,
        });
      }
      return createDemoConversationExports({
        conversationId,
        load() {
          const { userId } = requester;
          if (target.source === "preview") {
            // Let anonymous history expire with the visitor; known accounts can
            // reopen the same preview after an authentication refresh.
            const session =
              userId === undefined
                ? { scope: requester, key: target.conversation }
                : { scope: target.conversation, key: userId };
            return sessionExportStore({
              ...session,
              eligibility: exportEligibility(target),
            });
          }
          const stored = read();
          if (userId === undefined)
            return sessionExportStore({
              scope: requester,
              key: conversationId,
              eligibility: workspaceEligibility(stored),
            });
          const userHistory = stored.conversationExportsByUserId?.[userId];
          const history = userHistory?.[conversationId] ?? [];
          return {
            history,
            eligibility: () => workspaceEligibility(stored),
            prepend(record) {
              write({
                ...stored,
                conversationExportsByUserId: {
                  ...stored.conversationExportsByUserId,
                  [userId]: {
                    ...userHistory,
                    [conversationId]: [record, ...history],
                  },
                },
              });
            },
          };
        },
        respond: mockResponse,
        now,
        newId,
      });
    },
    saveConversationOrder({ projectSlug, expectedRevision, ids }) {
      return mockResponse((): SaveConversationOrderResult => {
        const stored = read();
        if (
          !stored.projects.some(
            (project) => project.projectSlug === projectSlug,
          )
        )
          return { status: "invalid" };
        const previous = storedOrder({ stored, projectSlug });
        if (previous.revision !== expectedRevision)
          return { status: "conflict" };
        if (
          !validProjectConversationOrder({
            ids,
            sources: projectConversationOrderSources({
              ...stored,
              projectSlug,
            }),
          })
        )
          return { status: "invalid" };
        if (ids.every((id, index) => id === previous.ids[index]))
          return { status: "saved", order: previous };
        const order = { ids: [...ids], revision: previous.revision + 1 };
        write({
          ...stored,
          conversationOrders: {
            ...stored.conversationOrders,
            [projectSlug]: order,
          },
        });
        return { status: "saved", order };
      });
    },
    sampleMappingParticipation,
    getOpinionReportTarget: () => ({ kind: "demo" }),
    getComparisonReportTarget: () => ({ kind: "demo" }),
    previewPrioritizationAnalysis: createSamplePrioritizationAnalysis,
    getCreationOptions() {
      const owner = readOrganizations?.();
      return mockResponse(() =>
        creationOptions(readOrganizations?.() === owner ? owner : undefined),
      );
    },
    loadWorkspace() {
      return mockResponse(() => {
        const stored = read();
        const provisioned = withStarterActivities(stored);
        const snapshot = workspaceSnapshot(provisioned);
        const initialized = initializeMappingResponseBaselines({
          stored: provisioned,
          participants: snapshot.gatheringParticipantResponsesByConversationId,
        });
        if (initialized || provisioned !== stored) write(provisioned);
        return snapshot;
      });
    },
    create(rawInput) {
      const owner = readOrganizations?.();
      return mockResponse((): CreateProjectResult => {
        if (readOrganizations && (!owner || readOrganizations() !== owner))
          return { success: false, reason: "organization_not_allowed" };
        const input = createProjectInputSchema.parse(rawInput);
        const stored = read();
        const { projects } = stored;
        if (
          Object.hasOwn(stored.deletedProjectIdsBySlug, input.projectSlug) ||
          projects.some((project) => project.projectSlug === input.projectSlug)
        ) {
          return { success: false, reason: "project_slug_already_exists" };
        }
        const affiliations = resolveProjectOrganizations({
          input,
          ...creationOptions(owner),
        });
        if (affiliations === undefined) {
          return { success: false, reason: "organization_not_allowed" };
        }
        const project = workspaceProjectSchema.parse({
          ...input,
          projectId: nextProjectId(stored),
          createdAt: now().toISOString(),
          ...affiliations,
        });
        write({ ...stored, projects: [...projects, project] });
        return { success: true, project };
      });
    },
    updateProjectSettings(input) {
      const owner = readOrganizations?.();
      return mockResponse(async () => {
        const background = projectHeaderBackgroundChangeSchema
          .optional()
          .parse(input.headerBackgroundChange);
        const uploadedImage =
          background?.kind === "upload"
            ? await encodeBackgroundImage(background.file)
            : undefined;
        // Read after encoding so we don't overwrite changes made during file I/O.
        if (readOrganizations && readOrganizations() !== owner)
          return undefined;
        const stored = read();
        const previous = stored.projects.find(
          (project) => project.projectSlug === input.projectSlug,
        );
        if (!previous) return undefined;
        const changingOwners = !sameProjectOwners({
          project: previous,
          ownerSlugs: input.ownerOrganizationSlugs,
        });
        if (
          readOrganizations &&
          changingOwners &&
          !owner?.canManageOwners(previous.ownerOrganizationSlugs)
        )
          return undefined;
        const options = creationOptions(owner);
        const affiliations = resolveProjectOrganizations({
          input,
          organizations: [
            ...options.organizations,
            ...previous.ownerOrganizations,
          ],
          publicOrganizations: projectPublicOrganizationChoices({
            project: previous,
            publicOrganizations: options.publicOrganizations,
          }),
        });
        if (!affiliations) return undefined;
        const project = workspaceProjectSchema.parse({
          ...previous,
          projectTitle: input.projectTitle,
          body: input.body,
          authentication: input.authentication,
          emailUpdates: input.emailUpdates,
          contact: input.contact,
          ownerOrganizationSlugs: input.ownerOrganizationSlugs,
          languageSettings: input.languageSettings,
          contentLocalizations: input.contentLocalizations,
          attributions: input.attributions,
          headerBackgroundImageSrc:
            background === undefined
              ? previous.headerBackgroundImageSrc
              : uploadedImage,
          ...affiliations,
        });
        return replaceProject({ stored, project });
      });
    },
    saveProjectSurvey({ projectSlug, expectedSurvey, survey: input }) {
      return mockResponse(() => {
        const stored = read();
        const previous = stored.projects.find(
          (project) => project.projectSlug === projectSlug,
        );
        if (!previous) return undefined;
        const proposed = optionalSurveySchema.parse(input);
        const baseline = optionalSurveySchema.parse(expectedSurvey);
        // Compare the outcome of the edit, including revisions assigned on save.
        // Identical submissions can then succeed without writing a second time.
        const survey =
          proposed &&
          projectSurveySchema.parse(
            finalizeSurveyEdit({ confirmedSurvey: baseline, survey: proposed }),
          );
        if (sameSurvey({ previous: previous.survey, survey })) return previous;
        if (!sameSurvey({ previous: previous.survey, survey: baseline }))
          return undefined;
        return replaceProject({
          stored,
          project: { ...previous, survey },
        });
      });
    },
    setProjectDirectoryVisibility(input) {
      return mockResponse(() => {
        const { projectSlug, directoryVisibility } =
          setProjectDirectoryVisibilityInputSchema.parse(input);
        const stored = read();
        const previous = stored.projects.find(
          (project) => project.projectSlug === projectSlug,
        );
        if (!previous) return undefined;
        return replaceProject({
          stored,
          project: { ...previous, directoryVisibility },
        });
      });
    },
    createConversationDraft(input) {
      return mockResponse(() => {
        const target = projectConversationDraftInputSchema.parse(input);
        const stored = read();
        if (
          !stored.projects.some(
            (project) => project.projectSlug === target.projectSlug,
          )
        )
          return undefined;
        const { projectSlug, conversationType, sourceSelection } = target;
        const sourceId = sourceSelection?.sourceId ?? target.sourceId;
        const id = newId();
        const source = sourceId
          ? findLinkedSource({
              snapshot: workspaceSnapshot(stored),
              projectSlug,
              sourceId,
              targetType: conversationType,
              targetId: id,
            })
          : undefined;
        if (sourceId && !source) return undefined;
        const selectedIds = sourceSelection?.selectedIds;
        if (source && selectedIds?.length) {
          const available = new Set(source.contributions.map(({ id }) => id));
          if (selectedIds.some((id) => !available.has(id))) return undefined;
        }
        const editorSettings = source
          ? initialConversationSettings({
              kind: conversationType,
              title: conversationType === "polis" ? source.title : "",
            })
          : undefined;
        if (editorSettings && source) {
          editorSettings.linkedConversation = selectLinkedConversation({
            source,
            targetType: conversationType,
            selection: selectedIds === undefined ? "all" : "specific",
            selectedIds,
            seenResponseIds: sourceSelection?.seenResponseIds,
            mappingOutputLanguageCode:
              sourceSelection?.mappingOutputLanguageCode,
          });
          editorSettings.participation = linkedParticipationSettings({
            participation: editorSettings.participation,
            source,
          });
        }
        const draft = projectConversationDraftSchema.parse({
          projectSlug,
          conversationType,
          id,
          ...(editorSettings && { editorSettings }),
          createdAt: now().toISOString(),
        });
        return appendDraft({ stored, draft });
      });
    },
    duplicateConversationDraft({
      projectSlug,
      conversationId,
      displayLanguage,
    }) {
      return mockResponse(() => {
        const stored = read();
        const source =
          stored.drafts.find((row) => row.id === conversationId) ??
          stored.conversations.find((row) => row.id === conversationId);
        if (source?.projectSlug !== projectSlug) return undefined;
        const parentId =
          "editorSettings" in source &&
          source.editorSettings?.participation.kind === "gathering" &&
          source.editorSettings.participation.gatheringMode === "amend"
            ? source.editorSettings.linkedConversation?.sourceId
            : undefined;
        const amendmentSource = parentId
          ? findLinkedSource({
              snapshot: workspaceSnapshot(stored),
              projectSlug,
              sourceId: parentId,
              targetType: "gathering",
              targetId: source.id,
            })
          : undefined;
        return appendDraft({
          stored,
          draft: duplicateConversationDraft({
            source,
            amendmentSource,
            displayLanguage,
            newId,
            createdAt: now().toISOString(),
          }),
        });
      });
    },
    saveConversationDraftSettings(input) {
      return mockResponse(() => {
        const { projectSlug, draftId, editorSettings, closeMappingIds } =
          saveConversationDraftSettingsSchema.parse(input);
        const stored = read();
        const draft = stored.drafts.find((item) => item.id === draftId);
        if (
          draft?.projectSlug !== projectSlug ||
          draft.conversationType !== editorSettings.participation.kind ||
          !canSaveEmailOverride({
            projects: stored.projects,
            projectSlug,
            settings: editorSettings.settings,
            previous: draft.editorSettings?.settings,
          })
        )
          return undefined;
        if (editorSettings.settings?.activitySurvey) {
          editorSettings.settings.activitySurvey = finalizeSurveyEdit({
            confirmedSurvey: draft.editorSettings?.settings?.activitySurvey,
            survey: editorSettings.settings.activitySurvey,
          });
        }
        return updateDraft({
          stored,
          draft,
          changes: { editorSettings },
          closeMappingIds,
        });
      });
    },
    saveConversationDraftSetup(input) {
      const { projectSlug, draftId, change, closeMappingIds } =
        saveConversationDraftSetupSchema.parse(input);
      const stored = read();
      const draft = stored.drafts.find((item) => item.id === draftId);
      if (draft?.projectSlug !== projectSlug) return undefined;
      if (change.kind === "content")
        return updateDraft({
          stored,
          draft,
          changes: { authoringContent: change.authoringContent },
          closeMappingIds,
        });
      if (change.participation.kind !== draft.conversationType)
        return undefined;
      const settings =
        draft.editorSettings ??
        initialConversationSettings({
          kind: draft.conversationType,
          title: "",
        });
      return updateDraft({
        stored,
        draft,
        changes: {
          editorSettings: {
            ...settings,
            participation: change.participation,
            ...(change.kind === "link" && {
              linkedConversation: change.linkedConversation,
            }),
          },
        },
        closeMappingIds,
      });
    },
    publishConversationDraft({
      projectSlug,
      draftId,
      setup,
      linkedConversation,
      closeMappingIds,
      manualSeedIds,
    }) {
      return mockResponse(() => {
        const stored = read();
        const draft = stored.drafts.find(({ id }) => id === draftId);
        if (
          draft?.projectSlug !== projectSlug ||
          draft.conversationType !== setup.conversationType ||
          !canSaveEmailOverride({
            projects: stored.projects,
            projectSlug,
            settings: draft.editorSettings?.settings,
          })
        )
          return undefined;
        const savedLink = draft.editorSettings?.linkedConversation;
        const link =
          linkedConversation === undefined
            ? savedLink
            : linkedConversation === null
              ? undefined
              : linkedConversationSchema.parse(linkedConversation);
        // Both views have been schema-parsed. A stale confirmation must not
        // publish new wording that the facilitator never saw in that dialog.
        if (
          draft.conversationType === "polis" &&
          link !== savedLink &&
          (!link ||
            !savedLink ||
            JSON.stringify(link) !==
              JSON.stringify({
                ...savedLink,
                closeSourceOnPublish: link.closeSourceOnPublish,
              }))
        )
          return undefined;
        const snapshot = link ? workspaceSnapshot(stored) : undefined;
        const linked =
          link && snapshot
            ? prepareLinkedPublication({
                link,
                source: findLinkedSource({
                  snapshot,
                  projectSlug,
                  targetType: draft.conversationType,
                  targetId: draftId,
                  sourceId: link.sourceId,
                  untitled: m.project_workspace_activity_untitled(),
                }),
                setup,
                participants:
                  snapshot.gatheringParticipantResponsesByConversationId?.get(
                    link.sourceId,
                  ) ?? [],
                newId,
              })
            : { setup };
        if (!linked) return undefined;
        const parsedSetup = (
          link ? linkedConversationSetupSchema : conversationSetupSchema
        ).parse(linked.setup);
        if (
          "seedStatements" in parsedSetup &&
          !acceptsRankingSources({
            stored,
            projectSlug,
            config: parsedSetup.rankingConfig,
            linkedSourceId: link?.sourceId,
            activitySurvey: draft.editorSettings?.settings?.activitySurvey,
          })
        )
          return undefined;
        if (
          manualSeedIds &&
          manualSeedIds.length !== conversationSeeds(setup).length
        )
          return undefined;
        const preservedIds = manualSeedIds ?? [];
        const newSeedCount =
          conversationSeeds(parsedSetup).length - preservedIds.length;
        const record = createdProjectConversationSchema.safeParse({
          ...linked,
          id: draft.id,
          projectSlug,
          createdAt: now().toISOString(),
          setup: parsedSetup,
          seedIds: [
            ...Array.from({ length: newSeedCount }, () => newId()),
            ...preservedIds,
          ],
          settings: draft.editorSettings?.settings,
          revision: 0,
          status: "open",
        });
        if (!record.success) return undefined;
        const conversation = record.data;
        const conversations = closeSelectedMappings({
          conversations: stored.conversations,
          projectSlug,
          config:
            "seedStatements" in conversation.setup
              ? conversation.setup.rankingConfig
              : undefined,
          linkedSourceId: conversation.linkedConversation?.sourceId,
          closeMappingIds,
        });
        if (!conversations) return undefined;
        // Replace in one write: validation or storage failure leaves the draft intact.
        write({
          ...stored,
          conversationOrders: ordersAfterLink({
            stored,
            draft,
            sourceId: link?.sourceId,
          }),
          drafts: stored.drafts.filter(({ id }) => id !== draftId),
          conversations: [
            conversation,
            ...conversations.map((row) =>
              link?.closeSourceOnPublish &&
              row.projectSlug === projectSlug &&
              row.id === link.sourceId &&
              row.status === "open"
                ? closeMockActivity(row)
                : row,
            ),
          ],
        });
        return conversation;
      });
    },
    updateCreatedConversation(input) {
      return mockResponse(() => {
        const { projectSlug, conversationId, expectedRevision, change } =
          updateCreatedConversationSchema.parse(input);
        const stored = read();
        const current = stored.conversations.find(
          (record) =>
            record.id === conversationId && record.projectSlug === projectSlug,
        );
        if (current?.revision !== expectedRevision) return undefined;
        if (
          change.kind === "status" &&
          change.closeMappingIds?.length &&
          (change.status !== "open" || current.status === "open")
        )
          return undefined;
        if (change.kind === "status" && change.status === current.status)
          return current;
        let next = {
          ...current,
          revision: current.revision + 1,
        };
        switch (change.kind) {
          case "status":
            if (change.status === "closed") next = closeMockActivity(current);
            else {
              next.status = "open";
              delete next.closedResultInputMode;
            }
            break;
          case "settings": {
            const { editorSettings } = change;
            const previousSurvey = current.settings?.activitySurvey;
            const survey = editorSettings.settings?.activitySurvey;
            if (
              current.status === "closed" &&
              !sameSurvey({ previous: previousSurvey, survey })
            )
              return undefined;
            if (editorSettings.settings && survey) {
              editorSettings.settings.activitySurvey = finalizeSurveyEdit({
                confirmedSurvey: previousSurvey,
                survey,
              });
            }
            const setup = applyPublishedEditorSettings({
              setup: current.setup,
              editorSettings,
            });
            if (
              !setup ||
              !canApplyPublishedSetup({ current, next: setup }) ||
              !canSaveEmailOverride({
                projects: stored.projects,
                projectSlug,
                settings: editorSettings.settings,
                previous: current.settings,
              })
            )
              return undefined;
            next.setup = setup;
            next.settings = editorSettings.settings;
            const inputMode = defaultResultInputMode(next.settings);
            if (
              inputMode !== defaultResultInputMode(current.settings) &&
              hasSwitchableClosedResult({
                conversation: current,
                hasMappingAnalysis:
                  current.id === stored.polisExampleConversationId,
                previewPrioritizationAnalysis:
                  createSamplePrioritizationAnalysis,
              })
            ) {
              next.closedResultInputMode = inputMode;
            }
            break;
          }
          case "setup": {
            const setup = normalizePublishedEdit({
              previous: current.setup,
              next: change.setup,
            });
            if (
              !canApplyPublishedSetup({
                current,
                next: setup,
                seedIds: change.seedIds,
              })
            )
              return undefined;
            const updated = createdProjectConversationSchema.safeParse({
              ...next,
              setup,
              seedIds: change.seedIds,
              publicComparisonItemAuthors: selectPublicComparisonItemAuthors({
                conversation: current,
                edit: { setup, seedIds: change.seedIds },
              }),
            });
            if (!updated.success) return undefined;
            next = updated.data;
            break;
          }
        }
        const config =
          "seedStatements" in next.setup ? next.setup.rankingConfig : undefined;
        const previous =
          "seedStatements" in current.setup
            ? current.setup.rankingConfig
            : undefined;
        if (
          config &&
          !acceptsRankingSources({
            stored,
            projectSlug,
            config,
            linkedSourceId: next.linkedConversation?.sourceId,
            activitySurvey: next.settings?.activitySurvey,
            previous,
          })
        )
          return undefined;
        if (
          next.setup.title !== current.setup.title ||
          next.setup.description !== current.setup.description
        )
          delete next.sourceLanguageCode;
        const conversations = closeSelectedMappings({
          conversations: stored.conversations,
          projectSlug,
          config,
          previousConfig: change.kind === "status" ? undefined : previous,
          linkedSourceId: next.linkedConversation?.sourceId,
          closeMappingIds: change.closeMappingIds,
        });
        if (!conversations) return undefined;
        write({
          ...stored,
          conversations: conversations.map((record) =>
            record.id === current.id ? next : record,
          ),
        });
        return next;
      });
    },
  };
  return {
    api,
    reset: () => {
      const stored = withStarterActivities(empty());
      if (stored.defaultProjectSlug) write(stored);
      else storage.removeItem(mockProjectsStorageKey);
      sessionExportHistories = new WeakMap<ExportSession, SessionHistories>();
      return workspaceSnapshot(stored);
    },
  };
}
