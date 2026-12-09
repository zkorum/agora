import { z } from "zod";

import type { ConversationExports } from "#lib/api/conversation-exports.js";
import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
import type { OpinionReportTarget } from "#lib/api/opinion-report.js";
import { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import {
  conversationEditorSettingsSchema,
  submittedEditorSettingsSchema,
} from "$logic/agora/conversation-settings.js";
import {
  linkedConversationSchema,
  linkedSourceSelectionSchema,
} from "$logic/agora/linked-conversation.js";
import type {
  RankingConfig,
  RankingSourceChoice,
} from "$logic/agora/plural-voting.js";
import type { PolisAnalysis, PolisVotes } from "$logic/agora/polis-analysis.js";
import type {
  PrioritizationAnalysis,
  PrioritizationAnalysisItem,
} from "$logic/agora/prioritization-analysis.js";
import type { ProjectConversationOrder } from "$logic/agora/project-conversation-order.js";
import {
  type CreateProjectInput,
  projectDirectoryVisibilitySchema,
  type ProjectOrganization,
  projectSlugSchema,
  type WorkspaceProject,
} from "$logic/agora/project-creation.js";
import type { projectHeaderBackgroundChangeSchema } from "$logic/agora/project-header-background.js";

import type { SupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import type { RankingMode } from "../../../../../shared/src/types/zod.js";
import type {
  CreatedProjectConversation,
  PublishConversationDraftInput,
  UpdateCreatedConversationInput,
} from "./conversation-setup.js";

export type PrioritizationPreviewInput = {
  readonly items: readonly PrioritizationAnalysisItem[];
  readonly audience: "participant" | "facilitator";
  readonly conversation: CreatedProjectConversation | undefined;
} & (
  | { readonly method: RankingMode }
  | {
      readonly method: "qv";
      readonly allowOpposition: boolean;
      readonly rankingConfig?: RankingConfig;
      readonly rankingSources?: readonly RankingSourceChoice[];
    }
);

export const projectConversationTypeSchema = z.enum([
  "gathering",
  "polis",
  "prioritizing",
]);
export type ProjectConversationType = z.infer<
  typeof projectConversationTypeSchema
>;

const draftIdentitySchema = z.strictObject({
  projectSlug: projectSlugSchema,
  conversationType: projectConversationTypeSchema,
});
export const projectConversationDraftInputSchema = draftIdentitySchema
  .extend({
    // Source-only callers use the default selection.
    sourceId: z.uuid().optional(),
    sourceSelection: linkedSourceSelectionSchema.optional(),
  })
  .refine(({ sourceId, sourceSelection }) => !sourceId || !sourceSelection, {
    message: "Specify a source ID or a source selection, not both",
  });
export type CreateProjectConversationDraftInput = z.infer<
  typeof projectConversationDraftInputSchema
>;

export const projectConversationDraftSchema = draftIdentitySchema
  .extend({
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    editorSettings: conversationEditorSettingsSchema.optional(),
    authoringContent: draftAuthoringContentSchema.optional(),
  })
  .strict()
  .refine(
    ({ conversationType, editorSettings }) =>
      editorSettings === undefined ||
      editorSettings.participation.kind === conversationType,
    {
      path: ["editorSettings"],
      message: "Settings do not match the draft's conversation type",
    },
  );
export type ProjectConversationDraft = z.infer<
  typeof projectConversationDraftSchema
>;

export const saveConversationDraftSettingsSchema = z.strictObject({
  projectSlug: projectSlugSchema,
  draftId: z.uuid(),
  editorSettings: submittedEditorSettingsSchema,
  closeMappingIds: z.array(z.uuid()).optional(),
});

const draftSetupChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("content"),
    authoringContent: draftAuthoringContentSchema,
  }),
  z.strictObject({
    kind: z.literal("participation"),
    participation: conversationEditorSettingsSchema.shape.participation,
  }),
  z.strictObject({
    kind: z.literal("link"),
    linkedConversation: linkedConversationSchema.or(z.undefined()),
    participation: conversationEditorSettingsSchema.shape.participation,
  }),
]);
export type ConversationDraftSetupChange = z.infer<
  typeof draftSetupChangeSchema
>;
export const saveConversationDraftSetupSchema =
  saveConversationDraftSettingsSchema
    .omit({ editorSettings: true })
    .extend({ change: draftSetupChangeSchema });

export interface ProjectCreationOptions {
  /** Eligible owner preselected for a new project; the creator can override it. */
  defaultOwnerOrganizationSlug: string | undefined;
  /** Organizations the current user may select as administrative owners. */
  organizations: readonly ProjectOrganization[];
  /** Listed identities available for public credit and contact affiliation. */
  publicOrganizations: readonly ProjectOrganization[];
}

export type CreateProjectResult =
  | { success: true; project: WorkspaceProject }
  | {
      success: false;
      reason: "project_slug_already_exists" | "organization_not_allowed";
    };

export interface ProjectWorkspaceSnapshot {
  conversationOrders?: Readonly<Record<string, ProjectConversationOrder>>;
  projects: readonly WorkspaceProject[];
  drafts: readonly ProjectConversationDraft[];
  conversations: readonly CreatedProjectConversation[];
  gatheringParticipantResponsesByConversationId?: ReadonlyMap<
    string,
    readonly GatheringParticipantResponse[]
  >;
  polisAnalysisByConversationId?: Readonly<Record<string, PolisAnalysis>>;
}

/** Historical cards showed created conversations first, then drafts. */
export function projectConversationOrderSources({
  projectSlug,
  conversations,
  drafts,
}: Pick<ProjectWorkspaceSnapshot, "conversations" | "drafts"> & {
  projectSlug: string;
}) {
  return [
    ...conversations.filter((row) => row.projectSlug === projectSlug),
    ...drafts
      .filter((row) => row.projectSlug === projectSlug)
      .map(conversationOrderSource),
  ];
}

export function conversationOrderSource(
  activity: ProjectConversationDraft | CreatedProjectConversation,
) {
  return {
    id: activity.id,
    linkedConversation:
      "setup" in activity
        ? activity.linkedConversation
        : activity.editorSettings?.linkedConversation,
  };
}

export type ProjectSettingsSection =
  | "details"
  | "name"
  | "description"
  | "organizations"
  | "public-credits"
  | "access"
  | "languages"
  | "email-updates";

export interface ProjectSettingsTarget {
  projectSlug: string;
  section: ProjectSettingsSection;
}

export function projectActivityStatusCounts({
  projectSlug,
  drafts,
  conversations,
}: Pick<ProjectWorkspaceSnapshot, "drafts" | "conversations"> & {
  projectSlug: string;
}) {
  const counts = { open: 0, closed: 0, drafts: 0 };
  for (const draft of drafts) {
    if (draft.projectSlug === projectSlug) counts.drafts++;
  }
  for (const conversation of conversations) {
    if (conversation.projectSlug === projectSlug) counts[conversation.status]++;
  }
  return counts;
}

export type WorkspaceDeletionTarget =
  | {
      kind: "project";
      projectSlug: string;
      expectedOwnerOrganizationSlugs: readonly string[];
      expectedActivityCounts: Readonly<
        ReturnType<typeof projectActivityStatusCounts>
      >;
    }
  | {
      kind: "conversation";
      projectSlug: string;
      conversationId: string;
      expectedStatus: "draft" | CreatedProjectConversation["status"];
    };

export const setProjectDirectoryVisibilityInputSchema = z.strictObject({
  projectSlug: projectSlugSchema,
  directoryVisibility: projectDirectoryVisibilitySchema,
});
export type SetProjectDirectoryVisibilityInput = z.infer<
  typeof setProjectDirectoryVisibilityInputSchema
>;

/** Writable settings only; directory visibility and record identity are separate. */
export type UpdateProjectSettingsInput = CreateProjectInput & {
  /** Omission preserves the current background. */
  headerBackgroundChange?: z.infer<typeof projectHeaderBackgroundChangeSchema>;
};

export type SaveConversationOrderResult =
  | { status: "saved"; order: ProjectConversationOrder }
  | { status: "conflict" | "invalid" };

export interface SampleMappingParticipation {
  readonly username: string;
  readonly authoredOpinionIds: ReadonlySet<string>;
  /** Oldest first; these votes are already counted in the sample report. */
  readonly votes: ReadonlyMap<string, keyof PolisVotes>;
}

export interface ConversationExportRequester {
  /** Visitors have no stable user ID; their session object scopes their history. */
  readonly userId: string | undefined;
}

export interface ConversationExportInput {
  requester: ConversationExportRequester;
  target:
    | { source: "workspace"; conversationId: string }
    | {
        source: "preview";
        conversation: CreatedProjectConversation;
        analysis: PolisAnalysis | undefined;
      };
}

/** Feature-facing API; components never import a particular implementation. */
export interface ProjectsApi {
  readonly sampleMappingParticipation?: SampleMappingParticipation;
  getOpinionReportTarget?: (input: {
    conversationId: string;
    opinionId: string;
  }) => OpinionReportTarget | undefined;
  // Comparison items are not opinion slugs; only the local report flow is supported.
  getComparisonReportTarget?: (input: {
    conversationId: string;
    itemId: string;
  }) => Extract<OpinionReportTarget, { kind: "demo" }> | undefined;
  getConversationExports?: (
    input: ConversationExportInput,
  ) => ConversationExports | undefined;
  saveConversationOrder: (input: {
    projectSlug: string;
    ids: string[];
    expectedRevision: number;
  }) => Promise<SaveConversationOrderResult>;
  previewPrioritizationAnalysis?: (
    input: PrioritizationPreviewInput,
  ) => PrioritizationAnalysis;
  getCreationOptions: () => Promise<ProjectCreationOptions>;
  loadWorkspace: () => Promise<ProjectWorkspaceSnapshot>;
  canDelete: (input: {
    project: WorkspaceProject;
    kind: WorkspaceDeletionTarget["kind"];
  }) => boolean;
  deleteWorkspaceItem: (
    target: WorkspaceDeletionTarget,
  ) => Promise<ProjectWorkspaceSnapshot | undefined>;
  create: (input: CreateProjectInput) => Promise<CreateProjectResult>;
  updateProjectSettings: (
    settings: UpdateProjectSettingsInput,
  ) => Promise<WorkspaceProject | undefined>;
  saveProjectSurvey: (input: {
    projectSlug: string;
    expectedSurvey: ProjectSurvey | undefined;
    survey: ProjectSurvey | undefined;
  }) => Promise<WorkspaceProject | undefined>;
  setProjectDirectoryVisibility: (
    input: SetProjectDirectoryVisibilityInput,
  ) => Promise<WorkspaceProject | undefined>;
  createConversationDraft: (
    input: CreateProjectConversationDraftInput,
  ) => Promise<ProjectConversationDraft | undefined>;
  duplicateConversationDraft: (input: {
    projectSlug: string;
    conversationId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
  }) => Promise<ProjectConversationDraft | undefined>;
  saveConversationDraftSettings: (
    input: z.infer<typeof saveConversationDraftSettingsSchema>,
  ) => Promise<ProjectConversationDraft | undefined>;
  /** Persist an accepted Setup edit before the tab can navigate or reload. */
  saveConversationDraftSetup: (
    input: z.infer<typeof saveConversationDraftSetupSchema>,
  ) => ProjectConversationDraft | undefined;
  publishConversationDraft: (
    input: PublishConversationDraftInput,
  ) => Promise<CreatedProjectConversation | undefined>;
  updateCreatedConversation: (
    input: UpdateCreatedConversationInput,
  ) => Promise<CreatedProjectConversation | undefined>;
}
