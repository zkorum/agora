import { httpErrors } from "@fastify/sensible";
import { eq } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { conversationTable, projectTable } from "@/shared-backend/schema.js";

/** Use the primary for preflight; repeat under the conversation lock at write time. */
export async function requiresContributionApproval({
    tx,
    conversationId,
}: {
    tx: PostgresTransaction | PostgresJsDatabase;
    conversationId: number;
}): Promise<boolean> {
    const policy = (
        await tx
            .select({
                override: conversationTable.preModerationEnabledOverride,
                projectDefault: projectTable.preModerationEnabled,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(eq(conversationTable.id, conversationId))
    ).at(0);
    if (policy === undefined) throw httpErrors.notFound();
    return policy.override ?? policy.projectDefault;
}

export async function requireImmediateContributionPublication(
    scope: Parameters<typeof requiresContributionApproval>[0],
): Promise<void> {
    if (await requiresContributionApproval(scope))
        throw httpErrors.conflict(
            "Contribution requires approval before publication",
        );
}
