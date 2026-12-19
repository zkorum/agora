import { ParticipantRestrictedError } from "#lib/api/api-request-error.js";
import type {
  ParticipantModerationDecision,
  ParticipantRestriction,
} from "#lib/api/participant-moderation.js";
import * as m from "#lib/paraglide/messages.js";

import type { ModerationFeed } from "./moderation-feed.svelte.js";

export type ModerationMethod = NonNullable<ModerationFeed["result"]>["kind"];
export interface LiftTarget {
  restriction: ParticipantRestriction;
  opener: HTMLElement;
}
export type ParticipantModerationTarget =
  NonNullable<ModerationFeed["participant"]> | LiftTarget;

export const scopeLabels = {
  activity: m.participant_moderation_activity,
  project: m.participant_moderation_project,
};

export function participantRestrictionNotice(error: unknown) {
  if (!(error instanceof ParticipantRestrictedError)) return;
  return restrictionNotice(error.restriction);
}

export function restrictionNotice(
  restriction: ParticipantRestrictedError["restriction"],
) {
  return restriction === "all"
    ? m.participant_moderation_notice_all()
    : m.participant_moderation_notice_posts();
}

export function restrictionLabel({
  method,
  scope,
  restriction,
}: {
  method: ModerationMethod;
  scope: ParticipantModerationDecision["scope"];
  restriction: ParticipantModerationDecision["restriction"];
}) {
  if (restriction === "none") return m.participant_moderation_none();
  if (scope === "project")
    return restriction === "all"
      ? m.participant_moderation_all()
      : m.participant_moderation_contributions();
  if (method === "gathering") return m.participant_moderation_response();
  if (restriction === "contributions") return m.participant_moderation_post();
  return method === "comparisons"
    ? m.participant_moderation_rank()
    : m.participant_moderation_vote();
}
