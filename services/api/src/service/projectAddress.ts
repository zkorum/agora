import { and, eq, isNull, ne } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    projectPublicSlugTable,
    projectTable,
} from "@/shared-backend/schema.js";

// A caller must hold the project row (or have just inserted it). The reservation
// is permanent, even when the project is unlisted, renamed or soft-deleted.
export async function claimProjectAddress({
    tx,
    projectId,
    publicSlug,
}: {
    tx: PostgresTransaction;
    projectId: number;
    publicSlug: string;
}): Promise<boolean> {
    // Internal scopes and never-published projects have a unique lookup key
    // but no public reservation. Don't claim their address either.
    const occupied = await tx
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slug, publicSlug),
                ne(projectTable.id, projectId),
                isNull(projectTable.deletedAt),
            ),
        );
    if (occupied.length > 0) return false;

    const claim = await tx
        .insert(projectPublicSlugTable)
        .values({ slug: publicSlug, projectId, isCurrent: false })
        .onConflictDoNothing({ target: projectPublicSlugTable.slug })
        .returning({ projectId: projectPublicSlugTable.projectId });
    if (claim.length === 0) {
        const reservations = await tx
            .select({ projectId: projectPublicSlugTable.projectId })
            .from(projectPublicSlugTable)
            .where(eq(projectPublicSlugTable.slug, publicSlug));
        if (reservations.at(0)?.projectId !== projectId) return false;
    }

    await tx
        .update(projectPublicSlugTable)
        .set({ isCurrent: false })
        .where(
            and(
                eq(projectPublicSlugTable.projectId, projectId),
                eq(projectPublicSlugTable.isCurrent, true),
                ne(projectPublicSlugTable.slug, publicSlug),
            ),
        );
    await tx
        .update(projectPublicSlugTable)
        .set({ isCurrent: true })
        .where(eq(projectPublicSlugTable.slug, publicSlug));
    await tx
        .update(projectTable)
        .set({ slug: publicSlug, updatedAt: new Date() })
        .where(
            and(
                eq(projectTable.id, projectId),
                ne(projectTable.slug, publicSlug),
            ),
        );
    return true;
}
