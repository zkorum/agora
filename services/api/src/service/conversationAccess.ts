import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { hasProjectCapability } from "@/service/projectAccess.js";

export type ConversationViewAccessLevel = "public" | "owner";

export async function getConversationViewAccessLevelForConversation({
    db,
    userId,
    projectId,
}: {
    db: PostgresDatabase;
    userId: string | undefined;
    projectId: number;
}): Promise<ConversationViewAccessLevel> {
    if (userId === undefined) {
        return "public";
    }

    const canViewRestrictedSurvey = await hasProjectCapability({
        db,
        userId,
        projectId,
        capability: "conversation_view_restricted_survey",
    });
    return canViewRestrictedSurvey ? "owner" : "public";
}
