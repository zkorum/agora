import {
  gatheringResponsesArePublic,
  type ParticipantProject,
} from "#lib/api/agora/participant-project.js";
import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
import type { PublishedPreviewAnalysis } from "#lib/api/published-preview-analysis.js";
import type { ResultsVisibility } from "#lib/api/results-visibility.js";
import * as m from "#lib/paraglide/messages.js";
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

export type PreviewGatheringCollection =
  | { visibility: Exclude<ResultsVisibility, "everyone">; responses?: never }
  | { visibility: "everyone"; responses: readonly GatheringAnalysisResponse[] };

export function gatheringPreviewMessage(
  collection: PreviewGatheringCollection,
) {
  switch (collection.visibility) {
    case "while_closed":
      return m.gathering_response_visibility_waiting();
    case "facilitators_only":
      return m.participant_gather_private();
    case "everyone":
      return undefined;
  }
}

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
  draftCollection,
  publishedAnalysis,
  activitySurveyDisplays,
  preModerationEnabled = false,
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
  draftCollection?: PreviewGatheringCollection;
  publishedAnalysis?: PublishedPreviewAnalysis;
  activitySurveyDisplays?: ChoiceDisplays;
  preModerationEnabled?: boolean;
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
    const { responseVisibility, ...previewParticipation } = participation;
    function collection(): PreviewGatheringCollection {
      if (draftCollection && draftCollection.visibility !== "everyone")
        return { visibility: draftCollection.visibility };
      if (publishedAnalysis?.kind === "restricted")
        return { visibility: publishedAnalysis.reason };
      if (
        (publishedAnalysis &&
          (publishedAnalysis.kind !== "gathering" ||
            publishedAnalysis.responses === undefined)) ||
        !gatheringResponsesArePublic({
          responseVisibility,
          linkedSourceId: linkedConversation?.sourceId,
          source: linkedSource,
        })
      )
        return { visibility: "facilitators_only" };

      const stagedIds = new Set(content.responses.map(({ id }) => id));
      return {
        visibility: "everyone",
        responses: [
          ...(draftCollection?.responses ?? []),
          ...(publishedAnalysis?.responses ?? []).filter(
            ({ responseSlugId }) => !stagedIds.has(responseSlugId),
          ),
          ...content.responses.map(({ id, answers }) => ({
            isSeed: true as const,
            responseSlugId: id,
            answers,
          })),
        ],
      };
    }
    return {
      ...common,
      activity: {
        kind: "gathering" as const,
        participation: previewParticipation,
        format: content.format,
        collection: collection(),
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
