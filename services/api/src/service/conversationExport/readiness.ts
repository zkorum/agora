import { selectAvailableConversation } from "./access.js";
import { getConversationViewAccessLevelForConversation } from "../conversationAccess.js";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { and, desc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import {
    conversationExportRequestTable,
    conversationExportGenerationTable,
} from "@/shared-backend/schema.js";
import type { GetExportReadinessResponse } from "@/shared/types/dto.js";

interface GetExportReadinessForConversationParams {
    db: PostgresDatabase;
    conversationSlugId: string;
    userId: string;
    cooldownSeconds: number;
    includePermissions?: boolean;
}

/**
 * Check if user can export a conversation.
 * Returns whether user has an active export, is in cooldown, or is ready to export.
 *
 * Three possible states:
 * - "active": User has a processing export for this conversation
 * - "cooldown": No active export, but this user recently exported (< cooldown period)
 * - "ready": No active export, no cooldown - user can export
 */
export async function getExportReadinessForConversation({
    db,
    conversationSlugId,
    userId,
    cooldownSeconds,
    includePermissions = false,
}: GetExportReadinessForConversationParams): Promise<GetExportReadinessResponse> {
    // Readiness is a separate request: resolve conversation and export state
    // together in a fresh writer-side transaction rather than a replica snapshot.
    return await db.transaction(
        async (tx) => {
            const conversations = await selectAvailableConversation({
                db: tx,
                conversationSlugId,
            });
            const conversationRecord = conversations.at(0);
            if (conversationRecord === undefined) {
                throw httpErrors.notFound("Conversation not found");
            }
            if (conversationRecord.conversationType !== "polis") {
                throw httpErrors.badRequest(
                    "Conversation export is only supported for Polis conversations",
                );
            }

            const conversationId = conversationRecord.id;
            const now = new Date();
            const cooldownStart = new Date(
                now.getTime() - cooldownSeconds * 1000,
            );

            // Resolve active and completed requests in one read so a completion
            // between two queries cannot produce contradictory readiness state.
            const recentExports = await tx
                .select({
                    exportSlugId: conversationExportRequestTable.slugId,
                    createdAt: conversationExportRequestTable.createdAt,
                    status: conversationExportRequestTable.status,
                })
                .from(conversationExportRequestTable)
                .innerJoin(
                    conversationExportGenerationTable,
                    and(
                        eq(
                            conversationExportGenerationTable.id,
                            conversationExportRequestTable.generationId,
                        ),
                        isNotNull(conversationExportGenerationTable.format),
                    ),
                )
                .where(
                    and(
                        eq(
                            conversationExportRequestTable.conversationId,
                            conversationId,
                        ),
                        eq(conversationExportRequestTable.userId, userId),
                        or(
                            eq(
                                conversationExportRequestTable.status,
                                "processing",
                            ),
                            cooldownSeconds > 0
                                ? and(
                                      eq(
                                          conversationExportRequestTable.status,
                                          "completed",
                                      ),
                                      gt(
                                          conversationExportRequestTable.createdAt,
                                          cooldownStart,
                                      ),
                                  )
                                : undefined,
                        ),
                        isNull(conversationExportRequestTable.deletedAt),
                        gt(conversationExportRequestTable.expiresAt, now),
                    ),
                )
                .orderBy(
                    desc(
                        eq(conversationExportRequestTable.status, "processing"),
                    ),
                    desc(conversationExportRequestTable.createdAt),
                )
                .limit(1);
            const latestExport = recentExports.at(0);

            if (latestExport?.status === "processing") {
                return {
                    status: "active",
                    exportSlugId: latestExport.exportSlugId,
                    createdAt: latestExport.createdAt,
                };
            }

            if (latestExport?.status === "completed") {
                const cooldownEndsAt = new Date(
                    latestExport.createdAt.getTime() + cooldownSeconds * 1000,
                );

                return {
                    status: "cooldown",
                    cooldownEndsAt,
                    lastExportSlugId: latestExport.exportSlugId,
                };
            }

            // Older clients strictly decode { status: "ready" }. Only compute and
            // disclose the permission to clients that requested it.
            if (!includePermissions) return { status: "ready" };
            const access = await getConversationViewAccessLevelForConversation({
                db: tx,
                projectId: conversationRecord.projectId,
                userId,
            });
            return { status: "ready", canIncludeVotes: access === "owner" };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
