import * as m from "#lib/paraglide/messages.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";
import type { OpinionVoteBreakdown } from "$ui/agora/view-types.js";

import type {
  ModerationReason,
  OpinionItem,
  OpinionModerationProperties,
} from "../../../../../shared/src/types/zod.js";

export const moderationReasons = {
  misleading: m.opinion_reason_misleading,
  antisocial: m.opinion_reason_antisocial,
  illegal: m.opinion_reason_illegal,
  doxing: m.opinion_reason_doxing,
  sexual: m.opinion_reason_sexual,
  spam: m.opinion_reason_spam,
  off_topic: m.opinion_reason_off_topic,
  other: m.opinion_reason_other,
} satisfies Record<ModerationReason, () => string>;

type MoveDetails = Readonly<
  Pick<
    Extract<OpinionModerationProperties, { status: "moderated" }>,
    "reason" | "explanation"
  >
>;
export type OpinionMove = MoveDetails & Pick<OpinionItem, "opinionSlugId">;

export interface ModerationOpinion {
  readonly opinionSlugId: OpinionItem["opinionSlugId"];
  readonly identity: StatementIdentity;
  readonly text: string;
  readonly voteBreakdown?: readonly OpinionVoteBreakdown[];
  readonly move?: MoveDetails;
}
