import {
    conversationTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { and, eq, exists, or } from "drizzle-orm";

export function polisAndBwsCondition(db: ReplicaDatabase) {
    return or(
        eq(conversationTable.conversationType, "polis"),
        and(
            eq(conversationTable.prioritizationType, "comparisons"),
            exists(
                db
                    .select({ id: rankingConversationConfigTable.id })
                    .from(rankingConversationConfigTable)
                    .where(
                        and(
                            eq(
                                rankingConversationConfigTable.id,
                                conversationTable.rankingConfigId,
                            ),
                            eq(
                                rankingConversationConfigTable.rankingMode,
                                "bws",
                            ),
                        ),
                    ),
            ),
        ),
    );
}
