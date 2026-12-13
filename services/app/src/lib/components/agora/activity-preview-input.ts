import {
  gatheringResponsesArePublic,
  type ParticipantProject,
} from "#lib/api/agora/participant-project.js";
import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
import type { PublishedPreviewAnalysis } from "#lib/api/published-preview-analysis.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import { uncalculatedQvRankingOptions } from "$logic/agora/prioritization-analysis.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";

import type { ChoiceDisplays } from "./activity-survey-config.js";
import type { AuthoringContent } from "./conversation-authoring.js";
import {
  previewSurveyInput,
  previewVotingReportInput,
} from "./preview-report-input.js";

export type PreviewStatement = AuthoringContent["statements"][number] & {
  identity?: StatementIdentity;
};

/** Project the participant-visible snapshot before passing anything to the iframe.
 * Linked review notes, rejected contributions and private responses belong to the editor. */
export function activityPreviewInput({
  settings,
  project,
  content,
  manualStatementCount,
  linkedSource,
  closed,
  dir,
  linkedGathering = linkedSource?.conversationType === "gathering",
  collectionRestriction,
  publishedAnalysis,
  activitySurveyDisplays,
  preModerationEnabled = false,
  publicSourceResponses,
  showQvCreditBalance = true,
}: {
  settings: ConversationEditorSettings;
  project: ParticipantProject;
  content: Omit<AuthoringContent, "statements"> & {
    statements: PreviewStatement[];
  };
  manualStatementCount: number | undefined;
  linkedSource:
    | Pick<
        LinkedConversationSource,
        "id" | "conversationType" | "responseVisibility"
      >
    | undefined;
  closed: boolean;
  dir: "ltr" | "rtl";
  linkedGathering?: boolean;
  collectionRestriction?: "while_closed";
  publishedAnalysis?: PublishedPreviewAnalysis;
  activitySurveyDisplays?: ChoiceDisplays;
  preModerationEnabled?: boolean;
  publicSourceResponses?: readonly GatheringAnalysisResponse[];
  showQvCreditBalance?: boolean;
}) {
  const { participation, linkedConversation } = settings;
  const common = {
    project,
    preModerationEnabled,
    dir,
    closed,
    title: settings.title,
    description: settings.description,
    participationMode:
      settings.settings?.authentication ?? project.authentication,
    activitySurvey: settings.settings?.activitySurvey,
    activitySurveyDisplays,
    activityEmailUpdates: settings.settings?.emailUpdates,
  };
  if (participation.kind === "gathering") {
    let publicResponses: readonly GatheringAnalysisResponse[] | undefined;
    if (
      !collectionRestriction &&
      (!publishedAnalysis ||
        (publishedAnalysis.kind === "gathering" &&
          publishedAnalysis.responses !== undefined)) &&
      gatheringResponsesArePublic({
        responseVisibility: participation.responseVisibility,
        linkedSourceId: linkedConversation?.sourceId,
        source: linkedSource,
      })
    ) {
      const stagedIds = new Set(content.responses.map(({ id }) => id));
      publicResponses = [
        ...(publicSourceResponses ?? []),
        ...(publishedAnalysis?.responses ?? []).filter(
          ({ responseSlugId }) => !stagedIds.has(responseSlugId),
        ),
        ...content.responses.map(({ id, answers }) => ({
          isSeed: true as const,
          responseSlugId: id,
          answers,
        })),
      ];
    }
    return {
      ...common,
      activity: {
        kind: "gathering" as const,
        participation,
        format: content.format,
        publicResponses,
        collectionRestriction:
          publishedAnalysis?.kind === "restricted" &&
          publishedAnalysis.reason === "while_closed"
            ? publishedAnalysis.reason
            : collectionRestriction,
        surveyReport:
          publishedAnalysis?.kind === "gathering"
            ? previewSurveyInput(publishedAnalysis.survey)
            : publishedAnalysis?.kind === "restricted" ||
                publishedAnalysis?.kind === "unavailable"
              ? publishedAnalysis
              : undefined,
      },
    };
  }
  return {
    ...common,
    activity: {
      kind: "voting" as const,
      publishedAnalysis:
        publishedAnalysis && publishedAnalysis.kind !== "gathering"
          ? previewVotingReportInput(publishedAnalysis)
          : undefined,
      showQvCreditBalance,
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
      statements: content.statements,
      manualStatementCount,
      linkedGathering,
    },
  };
}

export type ActivityPreviewInput = ReturnType<typeof activityPreviewInput>;
