import { z } from "zod";

import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import { projectAttributionRoleSchema } from "$logic/agora/project-attribution.js";
import {
  projectOrganizationSchema,
  type WorkspaceProject,
  workspaceProjectSchema,
} from "$logic/agora/project-creation.js";

import type { CreatedProjectConversation } from "./conversation-setup.js";
import { projectConversationTypeSchema } from "./projects.js";

const fields = workspaceProjectSchema.shape;
const logo = projectOrganizationSchema.shape.logo.unwrap().shape;
export const participantProjectSchema = z.strictObject({
  projectSlug: fields.projectSlug,
  projectTitle: fields.projectTitle,
  body: fields.body,
  contentLocalizations: fields.contentLocalizations,
  headerBackgroundImageSrc: fields.headerBackgroundImageSrc,
  directoryVisibility: fields.directoryVisibility,
  // Shared previews created before mock verification allowed guest participation.
  authentication: fields.authentication.default("guest"),
  // Older shared previews did not carry this default; absence is never Ask.
  emailUpdates: fields.emailUpdates.optional(),
  survey: fields.survey,
  credits: z.array(
    z.strictObject({
      name: z.string().min(1),
      organizationSlug:
        projectOrganizationSchema.shape.organizationSlug.optional(),
      image: logo.src.optional(),
      tone: logo.tone.optional(),
      initials: projectOrganizationSchema.shape.initials.optional(),
      // Older shared preview links don't carry a role. Never infer one.
      role: projectAttributionRoleSchema.optional(),
    }),
  ),
});

export type ParticipantProject = z.infer<typeof participantProjectSchema>;

/** Resolve only explicit public credits. Ownership alone is not a credit. */
export function participantProject(
  project: WorkspaceProject,
): ParticipantProject {
  const {
    projectSlug,
    projectTitle,
    body,
    contentLocalizations,
    headerBackgroundImageSrc,
    directoryVisibility,
    authentication,
    emailUpdates,
    survey,
  } = project;
  const organizations = new Map(
    [...project.ownerOrganizations, ...project.referencedOrganizations].map(
      (org) => [org.organizationSlug, org],
    ),
  );
  const credits = project.attributions.flatMap<
    ParticipantProject["credits"][number]
  >((credit) => {
    if (credit.source === "external")
      return [
        {
          name: credit.displayName,
          image: credit.imagePath,
          role: credit.role,
        },
      ];
    const org = organizations.get(credit.organizationSlug);
    return org
      ? [
          {
            name: org.name,
            organizationSlug: org.organizationSlug,
            initials: org.initials,
            image: org.logo?.src,
            tone: org.logo?.tone,
            role: credit.role,
          },
        ]
      : [];
  });
  return {
    projectSlug,
    projectTitle,
    body,
    contentLocalizations,
    headerBackgroundImageSrc,
    directoryVisibility,
    authentication,
    emailUpdates,
    survey,
    credits,
  };
}

/** A project can advertise an invitation-only activity without distributing its content. */
export const participantInvitationSchema = z.strictObject({
  projectSlug: fields.projectSlug,
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  status: z.enum(["open", "closed"]),
  settings: z.strictObject({ isIndexed: z.literal(false) }),
  setup: z.strictObject({
    conversationType: projectConversationTypeSchema,
    title: z.string(),
    description: z.string(),
  }),
});

export type ParticipantConversationCard =
  CreatedProjectConversation | z.infer<typeof participantInvitationSchema>;

export interface ParticipantShareSource {
  project: ParticipantProject;
  conversations: readonly ParticipantConversationCard[];
  conversationId?: string;
}

/** A linked round cannot make its source responses public. Older
 * publications without a source visibility snapshot stay private. */
export function gatheringResponsesArePublic({
  responseVisibility,
  linkedSourceId,
  source,
}: {
  responseVisibility: "everyone" | "facilitators";
  linkedSourceId: string | undefined;
  source:
    Pick<LinkedConversationSource, "id" | "responseVisibility"> | undefined;
}) {
  return (
    responseVisibility === "everyone" &&
    (linkedSourceId === undefined ||
      (source?.id === linkedSourceId &&
        source.responseVisibility === "everyone"))
  );
}

export function hasPublicGatheringResponses(row: CreatedProjectConversation) {
  return (
    row.setup.conversationType === "gathering" &&
    gatheringResponsesArePublic({
      responseVisibility: row.setup.responseVisibility,
      linkedSourceId: row.linkedConversation?.sourceId,
      source: row.linkedSourceAtPublish,
    })
  );
}
