import {
  type AuthoringContent,
  sameAnswers,
} from "./conversation-authoring.js";
import type { ParticipationSettings } from "./conversation-settings.js";

// Keep only inline changes not already covered by the explicit Settings save.
// Start from `confirmed` so an unrelated dialog change cannot be rolled back.
function remainingParticipation({
  previous,
  edited,
  confirmed,
}: {
  previous: ParticipationSettings;
  edited: ParticipationSettings;
  confirmed: ParticipationSettings;
}): ParticipationSettings | undefined {
  if (
    previous.kind === "polis" &&
    edited.kind === "polis" &&
    confirmed.kind === "polis"
  ) {
    const display =
      previous.display === edited.display ? confirmed.display : edited.display;
    const allowNewOpinions =
      previous.allowNewOpinions === edited.allowNewOpinions
        ? confirmed.allowNewOpinions
        : edited.allowNewOpinions;
    if (
      display !== confirmed.display ||
      allowNewOpinions !== confirmed.allowNewOpinions
    )
      return { ...confirmed, display, allowNewOpinions };
  }
  if (
    previous.kind === "gathering" &&
    edited.kind === "gathering" &&
    confirmed.kind === "gathering" &&
    edited.allowNewResponses !== previous.allowNewResponses &&
    edited.allowNewResponses !== confirmed.allowNewResponses
  )
    return { ...confirmed, allowNewResponses: edited.allowNewResponses };
  if (
    previous.kind === "prioritizing" &&
    previous.method === "qv" &&
    edited.kind === "prioritizing" &&
    confirmed.kind === "prioritizing"
  ) {
    const before = JSON.stringify(previous.rankingConfig);
    // Saving a different ranking configuration in Settings supersedes the
    // staged one. Keep it staged only if the dialog edited unrelated fields.
    if (
      before === JSON.stringify(confirmed.rankingConfig) &&
      before !== JSON.stringify(edited.rankingConfig)
    ) {
      return { ...confirmed, rankingConfig: edited.rankingConfig };
    }
    return undefined;
  }
  if (
    previous.kind === "prioritizing" &&
    edited.kind === "prioritizing" &&
    confirmed.kind === "prioritizing" &&
    edited.allowParticipantStatements !== previous.allowParticipantStatements &&
    edited.allowParticipantStatements !== confirmed.allowParticipantStatements
  )
    return {
      ...confirmed,
      allowParticipantStatements: edited.allowParticipantStatements,
    };
  return undefined;
}

/** One active published editor. No storage or cross-activity cache. */
export function createPublishedSetupEdits() {
  let participation = $state.raw<ParticipationSettings>();
  let content = $state.raw<AuthoringContent>();
  let saveFailed = $state(false);
  return {
    get participation() {
      return participation;
    },
    get content() {
      return content;
    },
    get dirty() {
      return participation !== undefined || content !== undefined;
    },
    get saveFailed() {
      return saveFailed;
    },
    reportFailure() {
      saveFailed = true;
    },
    discard() {
      participation = undefined;
      content = undefined;
      saveFailed = false;
    },
    stageParticipation({
      saved,
      next,
    }: {
      saved: ParticipationSettings;
      next: ParticipationSettings;
    }) {
      participation = remainingParticipation({
        previous: saved,
        edited: next,
        confirmed: saved,
      });
      saveFailed = false;
    },
    settingsSaved({
      previous,
      confirmed,
    }: {
      previous: ParticipationSettings;
      confirmed: ParticipationSettings;
    }) {
      if (participation)
        participation = remainingParticipation({
          previous,
          edited: participation,
          confirmed,
        });
      saveFailed = false;
    },
    stageContent({
      saved,
      next,
    }: {
      saved: AuthoringContent;
      next: AuthoringContent;
    }) {
      // Only published rows are editable here; the format is locked. Compare
      // payload values, not editor IDs, so undoing an edit clears the dirty state.
      const sameStatements =
        saved.statements === next.statements ||
        (saved.statements.length === next.statements.length &&
          saved.statements.every(
            (row, index) => row.content === next.statements[index]?.content,
          ));
      const sameResponses =
        saved.responses === next.responses ||
        (saved.responses.length === next.responses.length &&
          saved.responses.every((row, index) => {
            const other = next.responses[index];
            return (
              row === other ||
              sameAnswers({ left: row.answers, right: other.answers })
            );
          }));
      content =
        sameStatements && sameResponses
          ? undefined
          : {
              format: saved.format,
              statements: next.statements,
              responses: next.responses,
            };
      saveFailed = false;
    },
  };
}
