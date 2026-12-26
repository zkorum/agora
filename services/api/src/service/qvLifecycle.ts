import { eq, sql } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    qvCalculationStateTable,
    qvCalculationTable,
    realtimeEventOutboxTable,
    realtimeEventOutboxTopicTable,
} from "@/shared-backend/schema.js";
import {
    buildRealtimeConversationTopic,
    type SSEEventDataByType,
} from "@/shared/types/dto.js";

export async function transitionQvCalculation({
    db,
    conversationId,
    conversationSlugId,
    action,
}: {
    db: PostgresTransaction;
    conversationId: number;
    conversationSlugId: string;
    action: "open" | "close";
}): Promise<void> {
    await db
        .insert(qvCalculationStateTable)
        .values({ conversationId })
        .onConflictDoNothing();
    const states = await db
        .update(qvCalculationStateTable)
        .set({
            generation: sql`${qvCalculationStateTable.generation} + 1`,
        })
        .where(eq(qvCalculationStateTable.conversationId, conversationId))
        .returning();
    const state = states.at(0);
    if (state === undefined) throw new Error("QV lifecycle state unavailable");
    if (action === "close") {
        await db
            .insert(qvCalculationTable)
            .values({ conversationId, generation: state.generation });
    }
    const payload: SSEEventDataByType["conversation_qv_calculation_updated"] = {
        conversationSlugId,
        generation: state.generation,
        status: action === "open" ? "open" : "calculating",
    };
    await queueQvCalculationUpdated({ db, payload });
}

async function queueQvCalculationUpdated({
    db,
    payload,
}: {
    db: PostgresTransaction;
    payload: SSEEventDataByType["conversation_qv_calculation_updated"];
}): Promise<void> {
    const events = await db
        .insert(realtimeEventOutboxTable)
        .values({
            eventType: "conversation_qv_calculation_updated",
            payload,
        })
        .returning({ id: realtimeEventOutboxTable.id });
    const event = events.at(0);
    if (event === undefined) throw new Error("QV lifecycle event unavailable");
    await db.insert(realtimeEventOutboxTopicTable).values({
        eventId: event.id,
        topic: buildRealtimeConversationTopic({
            conversationSlugId: payload.conversationSlugId,
        }),
    });
}
