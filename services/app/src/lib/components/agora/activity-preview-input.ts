import type { ConversationSetup } from "#lib/api/agora/conversation-setup.js";
import { editorContent } from "#lib/api/agora/draft-authoring.js";
import {
  gatheringResponsesArePublic,
  type ParticipantProject,
} from "#lib/api/agora/participant-project.js";
import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import { uncalculatedQvRankingOptions } from "$logic/agora/prioritization-analysis.js";

import type { AuthoringContent } from "./conversation-authoring.js";

/** Project the participant-visible snapshot before passing anything to the iframe.
 * Linked review notes, rejected contributions and private responses belong to the editor. */
export function activityPreviewInput({
  settings,
  project,
  setup,
  content,
  manualStatementCount,
  linkedSource,
  closed,
  dir,
}: {
  settings: ConversationEditorSettings;
  project: ParticipantProject;
  setup: ConversationSetup | undefined;
  content: AuthoringContent;
  manualStatementCount: number | undefined;
  linkedSource:
    | Pick<
        LinkedConversationSource,
        "id" | "conversationType" | "responseVisibility"
      >
    | undefined;
  closed: boolean;
  dir: "ltr" | "rtl";
}) {
  const { participation, linkedConversation } = settings;
  const linkedSetup = linkedConversation ? setup : undefined;
  const common = {
    project,
    dir,
    closed,
    title: settings.title,
    description: settings.description,
    participationMode:
      settings.settings?.authentication ?? project.authentication,
    activitySurvey: settings.settings?.activitySurvey,
    activityEmailUpdates: settings.settings?.emailUpdates,
  };
  if (participation.kind === "gathering") {
    const gathering =
      linkedSetup?.conversationType === "gathering" ? linkedSetup : undefined;
    let publicResponses: readonly GatheringAnalysisResponse[] | undefined;
    if (
      gatheringResponsesArePublic({
        responseVisibility: participation.responseVisibility,
        linkedSourceId: linkedConversation?.sourceId,
        source: linkedSource,
      })
    ) {
      const responses = gathering
        ? editorContent({ source: gathering }).responses
        : content.responses;
      publicResponses = responses.map(({ id, answers }) => ({
        isSeed: true,
        responseSlugId: id,
        answers,
      }));
    }
    return {
      ...common,
      activity: {
        kind: "gathering" as const,
        participation,
        format: gathering?.responseFormat ?? content.format,
        publicResponses,
      },
    };
  }
  return {
    ...common,
    activity: {
      kind: "voting" as const,
      rankingOptions:
        participation.kind === "prioritizing" && participation.method === "qv"
          ? uncalculatedQvRankingOptions(participation.rankingConfig)
          : undefined,
      participation:
        participation.kind === "polis"
          ? participation
          : {
              kind: participation.kind,
              method: participation.method,
              allowParticipantStatements:
                participation.allowParticipantStatements,
              allowOpposition: participation.allowOpposition,
            },
      statements: linkedSetup
        ? editorContent({ source: linkedSetup }).statements
        : content.statements,
      manualStatementCount,
      linkedGathering: linkedSource?.conversationType === "gathering",
    },
  };
}

export type ActivityPreviewInput = ReturnType<typeof activityPreviewInput>;
