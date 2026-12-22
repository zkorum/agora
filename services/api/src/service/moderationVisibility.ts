import { and, eq, exists, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { userTable } from "@/shared-backend/schema.js";

export function siteModeratorViewerCondition({
    db,
    userId,
}: {
    db: ReplicaDatabase;
    userId: string;
}) {
    const viewer = alias(userTable, "moderation_history_viewer");
    return exists(
        db
            .select({ id: viewer.id })
            .from(viewer)
            .where(
                and(
                    eq(viewer.id, userId),
                    eq(viewer.isSiteModerator, true),
                    eq(viewer.isDeleted, false),
                    isNull(viewer.authRestrictedAt),
                ),
            ),
    ).mapWith((value: unknown) => value === true);
}
