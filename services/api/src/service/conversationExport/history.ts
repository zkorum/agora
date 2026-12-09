import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getReplicaDatabase } from "@/shared-backend/db.js";
import {
    conversationExportGenerationTable as generation,
    conversationExportRequestTable as request,
} from "@/shared-backend/schema.js";
import type { GetConversationExportHistoryResponse } from "@/shared/types/dto.js";
import { selectAvailableConversation } from "./access.js";

export async function getConversationExportHistory({
    db,
    conversationSlugId,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
}): Promise<GetConversationExportHistoryResponse> {
    // History contains display metadata only. Opening a download checks current access separately.
    const reader = getReplicaDatabase(db);
    const conversation = selectAvailableConversation({
        db: reader,
        conversationSlugId,
    }).as("activity");
    const nativeRequests = reader
        .select({
            conversationId: request.conversationId,
            exportSlugId: request.slugId,
            status: request.status,
            createdAt: request.createdAt,
        })
        .from(request)
        .innerJoin(generation, eq(generation.id, request.generationId))
        .where(
            and(
                eq(request.userId, userId),
                isNotNull(generation.format),
                isNull(request.deletedAt),
                gt(request.expiresAt, new Date()),
            ),
        )
        .as("native_requests");
    const rows = await reader
        .select({
            conversationType: conversation.conversationType,
            item: {
                exportSlugId: nativeRequests.exportSlugId,
                status: nativeRequests.status,
                createdAt: nativeRequests.createdAt,
            },
        })
        .from(conversation)
        .leftJoin(
            nativeRequests,
            eq(nativeRequests.conversationId, conversation.id),
        )
        .orderBy(
            desc(nativeRequests.createdAt),
            desc(nativeRequests.exportSlugId),
        )
        .limit(7);
    const activity = rows.at(0);
    if (activity !== undefined && activity.conversationType !== "polis") {
        throw httpErrors.badRequest(
            "Conversation export is only supported for Polis conversations",
        );
    }
    return rows.flatMap(({ item }) => (item === null ? [] : [item]));
}
