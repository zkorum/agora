import { generateRandomSlugId } from "@/crypto.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    gatheringResponseSubmissionTable,
    notificationContributionDecisionTable,
    notificationTable,
    opinionSubmissionTable,
} from "@/shared-backend/schema.js";
import type { SubmissionScope } from "./contributionSubmissions.js";

type Decision =
    | {
          decision: "approved" | "rejected";
          table: SubmissionScope["table"];
          submissionId: number;
      }
    | {
          decision: "moved" | "restored";
          content:
              | "opinionContentId"
              | "rankingItemContentId"
              | "gatheringResponseContentId";
          contentId: number;
      };

// Always use the transaction that won the transition. A lost response must
// neither lose the notification nor create a second one on a stale decision.
export async function notifyContributionDecision({
    tx,
    authorId,
    ...event
}: Decision & { tx: PostgresTransaction; authorId: string }) {
    const [parent] = await tx
        .insert(notificationTable)
        .values({
            slugId: generateRandomSlugId(),
            userId: authorId,
            notificationType: "contribution_decision",
        })
        .returning({ id: notificationTable.id });
    const target =
        "content" in event
            ? { [event.content]: event.contentId }
            : event.table === opinionSubmissionTable
              ? { opinionSubmissionId: event.submissionId }
              : event.table === gatheringResponseSubmissionTable
                ? { gatheringResponseSubmissionId: event.submissionId }
                : { prioritizationItemSubmissionId: event.submissionId };
    await tx.insert(notificationContributionDecisionTable).values({
        notificationId: parent.id,
        decision: event.decision,
        ...target,
    });
}
