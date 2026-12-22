import type { MappingDraftPreview } from "#lib/api/mapping-draft-preview.js";
import type { MappingDraft } from "$state/agora/mapping-draft-setup.js";

import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { activityPreviewInput } from "./activity-preview-input.js";
import type { draftSettingsPreview } from "./draft-settings-preview.js";
import { practiceProject, practiceSurvey } from "./practice-project.js";

export function mappingDraftPreviewInput({
  draft,
  preferences,
  setup,
  savedPreModerationOverride,
  savedShareWhenClosed,
  dir,
}: {
  draft: MappingDraftPreview;
  preferences?: ReturnType<typeof draftSettingsPreview>;
  setup: MappingDraft;
  savedPreModerationOverride: boolean | null | undefined;
  savedShareWhenClosed?: boolean;
  dir: "ltr" | "rtl";
}) {
  const linked = draft.linkedSeedOpinions
    .map(htmlToCountedText)
    .filter((text) => text.trim());
  const manual = setup.seedOpinions
    .map(({ content }) => htmlToCountedText(content))
    .filter((text) => text.trim());
  const statements = [...linked, ...manual].map((content, index) => ({
    id: `preview-opinion-${index}`,
    content,
  }));
  return activityPreviewInput({
    draftVotingVisibility: setup.communityResultsVisibility,
    preferredOpinionGroupCount: setup.preferredOpinionGroupCount,
    activitySurveyDisplays: preferences?.displays,
    settings: {
      title: setup.conversationTitle,
      description: htmlToCountedText(setup.conversationBody ?? ""),
      participation: {
        kind: "polis",
        votingPresentation: setup.votingPresentation,
        allowNewOpinions: setup.allowParticipantStatements,
      },
      settings: preferences?.settings ?? {
        shareWhenClosed: savedShareWhenClosed,
        emailUpdates: draft.emailUpdatesEnabled ? "ask" : "off",
        activitySurvey: practiceSurvey(draft.activitySurvey),
      },
    },
    project: {
      ...practiceProject({
        project: draft.project,
        authentication:
          preferences?.projectParticipationMode ?? draft.participationMode,
      }),
      credits: draft.project.attributions.map(
        ({ displayName, imageUrl, ...credit }) => ({
          ...credit,
          name: displayName,
          image: imageUrl,
        }),
      ),
    },
    content: { statements, format: [] },
    linkedSource: undefined,
    manualStatementCount: manual.length,
    preModerationEnabled:
      (preferences ? preferences.approval : savedPreModerationOverride) ??
      draft.project.preModerationEnabled,
    closed: false,
    dir,
  });
}
