import { and, eq, exists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { userTable } from "@/shared-backend/schema.js";

/** Check the actor on the same database view as the moderation target. */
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
                ),
            ),
    ).mapWith((value: unknown) => value === true);
}
