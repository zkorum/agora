import type { SubmittedStatementIdentity } from "$logic/agora/statement-identity.js";
import type { OpinionVoteBreakdown } from "$ui/agora/view-types.js";

import type {
  OpinionItem,
  OpinionModerationProperties,
} from "../../../../../shared/src/types/zod.js";

type MoveDetails = Readonly<
  Pick<
    Extract<OpinionModerationProperties, { status: "moderated" }>,
    "reason" | "explanation"
  >
>;
export type OpinionMove = MoveDetails & Pick<OpinionItem, "opinionSlugId">;

export interface ModerationOpinion {
  readonly opinionSlugId: OpinionItem["opinionSlugId"];
  readonly identity: SubmittedStatementIdentity;
  readonly text: string;
  readonly voteBreakdown?: readonly OpinionVoteBreakdown[];
  readonly move?: MoveDetails;
}
