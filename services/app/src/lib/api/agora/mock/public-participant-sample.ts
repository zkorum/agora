import { conversationSettingsSchema } from "$logic/agora/conversation-settings.js";
import type { ParticipantDestination } from "$logic/agora/participant-paths.js";

import type { CreatedProjectConversation } from "../conversation-setup.js";
import {
  type ParticipantConversationCard,
  type ParticipantProject,
  participantProject,
  participantProjectSchema,
  type ParticipantShareSource,
} from "../participant-project.js";
import { participantPreviewData } from "./participant-preview.js";
import { publicStarterSnapshot } from "./projects.js";
import { sampleGatheringResponses } from "./sample-gathering-activity.js";
import { hasSampleComparisonBylines } from "./sample-prioritization-activities.js";

// Published identifiers refer to shipped fixtures, never to the receiving browser's workspace.
export const publicSampleSlug = "riverside-demo";
const activityIds = {
  polis: "dd21a9aa-edba-42ff-8701-000000000001",
  pairwise: "dd21a9aa-edba-42ff-8701-000000000002",
  bws: "dd21a9aa-edba-42ff-8701-000000000003",
  qv: "dd21a9aa-edba-42ff-8701-000000000004",
  gathering: "dd21a9aa-edba-42ff-8701-000000000005",
} as const;

export const publicSampleHistoryDestination = {
  projectSlug: publicSampleSlug,
  conversationId: activityIds.pairwise,
};

function activityId({ setup }: CreatedProjectConversation) {
  if (setup.conversationType !== "prioritizing")
    return activityIds[setup.conversationType];
  return activityIds[
    setup.prioritizationType === "qv" ? "qv" : setup.comparisonMethod
  ];
}

export function createPublicParticipantSample() {
  const snapshot = publicStarterSnapshot();
  const [starter] = snapshot.projects;
  const project = {
    ...participantProject(starter),
    projectSlug: publicSampleSlug,
  };
  const preview = participantPreviewData({
    project,
    conversations: snapshot.conversations.map((row) => ({
      ...row,
      projectSlug: publicSampleSlug,
      id: activityId(row),
      ...(row.sampleQvMappingId && { sampleQvMappingId: activityIds.polis }),
    })),
    hasSampleAnalysis: (id) => id === activityIds.polis,
    gatheringResponses: () => sampleGatheringResponses,
  });
  const templates = new Map(
    snapshot.conversations.map((row) => [activityId(row), row]),
  );
  const mapping = templates.get(activityIds.polis);
  const projectContent = (value: ParticipantProject) =>
    JSON.stringify(
      participantProjectSchema.parse({
        ...value,
        projectSlug: publicSampleSlug,
      }),
    );
  const expectedProjectContent = projectContent(project);
  const settingsContent = (row: CreatedProjectConversation) => {
    if (!row.settings) return undefined;
    const settings = conversationSettingsSchema.parse(row.settings);
    // The local example generates its own survey question and option IDs.
    return JSON.stringify({
      ...settings,
      activitySurvey: settings.activitySurvey?.questions.map((question) => ({
        ...question,
        id: undefined,
        options: question.options.map((option) => ({
          ...option,
          id: undefined,
        })),
      })),
    });
  };

  function match(row: ParticipantConversationCard) {
    if (
      !("seedIds" in row) ||
      row.revision !== 0 ||
      row.linkedConversation ||
      ("seedStatements" in row.setup &&
        !row.sampleQvSeedIds?.every(
          (id, index) => id === row.seedIds[index],
        )) ||
      ("comparisonMethod" in row.setup && !hasSampleComparisonBylines(row)) ||
      row.settings?.isIndexed === false
    )
      return undefined;
    const id = activityId(row);
    const template = templates.get(id);
    // Missing optionals are omitted by JSON in both persisted and live data.
    // Seed IDs and publication timestamps differ for every local workspace.
    return row.status === template?.status &&
      row.sampleQvCapture === template.sampleQvCapture &&
      row.closedResultInputMode === template.closedResultInputMode &&
      JSON.stringify(row.setup) === JSON.stringify(template.setup) &&
      settingsContent(row) === settingsContent(template)
      ? id
      : undefined;
  }
  return {
    preview: {
      ...preview,
      createdAt: starter.createdAt,
      sampleAnalysisIds: new Set(preview.sampleAnalysisIds),
      importedHash: undefined,
      analysis: mapping && snapshot.polisAnalysisByConversationId?.[mapping.id],
    },
    destination(
      source: ParticipantShareSource,
    ): ParticipantDestination | undefined {
      if (projectContent(source.project) !== expectedProjectContent)
        return undefined;
      if (source.conversationId !== undefined) {
        const row = source.conversations.find(
          (row) => row.id === source.conversationId,
        );
        const id = row && match(row);
        return id
          ? { projectSlug: publicSampleSlug, conversationId: id }
          : undefined;
      }
      if (
        source.conversations.length !== preview.conversations.length ||
        source.conversations.some(
          (row, index) => match(row) !== preview.conversations[index].id,
        )
      )
        return undefined;
      return { projectSlug: publicSampleSlug };
    },
  };
}
