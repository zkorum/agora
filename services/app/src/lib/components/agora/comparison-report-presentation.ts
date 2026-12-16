import type { ComparisonReport } from "#lib/api/comparison-report.js";
import * as m from "#lib/paraglide/messages.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

export function comparisonCheckpointLabel(
  checkpoint: ComparisonReport["checkpoints"][number],
) {
  if (checkpoint.reasons.some(({ reason }) => reason === "conversation_closed"))
    return m.conversation_status_closed();
  const reason = checkpoint.reasons.at(0);
  if (reason?.reason === "major_participation_milestone")
    return m.comparison_checkpoint_participants({
      count: formatExactAmount(reason.participantCount),
    });
  if (reason?.reason === "major_vote_milestone")
    return m.comparison_checkpoint_comparisons({
      count: formatExactAmount(reason.voteCount),
    });
  // The report includes the earliest snapshot even before any milestone.
  return m.polis_controls_start();
}
