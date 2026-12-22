import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    projectPublicSlugTable as address,
    projectTable,
} from "@/shared-backend/schema.js";
import { tryClaimPublicAddress } from "./publicAddress.js";

export async function releaseProjectAddress({
    tx,
    projectId,
}: {
    tx: PostgresTransaction;
    projectId: number;
}) {
    const internalSlug = `project-${randomUUID()}`;
    await tx
        .update(projectTable)
        .set({ slug: internalSlug, updatedAt: new Date() })
        .where(eq(projectTable.id, projectId));
    await tx
        .update(address)
        .set({ isCurrent: false, slug: internalSlug })
        .where(
            and(eq(address.projectId, projectId), eq(address.isCurrent, true)),
        );
}

export async function claimProjectAddress({
    tx,
    projectId,
    publicSlug,
}: {
    tx: PostgresTransaction;
    projectId: number;
    publicSlug: string;
}): Promise<boolean> {
    return await tryClaimPublicAddress({
        tx,
        claim: async (savepoint) => {
            // The active slug index also protects unpublished Vue lookup keys.
            await savepoint
                .update(projectTable)
                .set({ slug: publicSlug, updatedAt: new Date() })
                .where(
                    and(
                        eq(projectTable.id, projectId),
                        ne(projectTable.slug, publicSlug),
                    ),
                );
            const updated = await savepoint
                .update(address)
                .set({ slug: publicSlug })
                .where(
                    and(
                        eq(address.projectId, projectId),
                        eq(address.isCurrent, true),
                    ),
                )
                .returning({ slug: address.slug });
            if (updated.length === 0) {
                await savepoint.insert(address).values({
                    projectId,
                    slug: publicSlug,
                    isCurrent: true,
                });
            }
        },
    });
}
