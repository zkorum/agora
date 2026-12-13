import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { fetchAnalysisCheckpointsByConversationSlugId } from "./conversationViewSnapshot.js";

// Two independently admitted reads can straddle a refresh. Only join a map
// to its own survey distribution, even when both sets use the same group keys.
export function surveyFrame({
    conversationSlugId,
    viewSnapshotId,
    candidateId,
}: {
    conversationSlugId: string;
    viewSnapshotId: number;
    candidateId?: number;
}) {
    return createHash("sha256")
        .update(
            JSON.stringify([
                "mapping-survey",
                conversationSlugId,
                viewSnapshotId,
                candidateId,
            ]),
        )
        .digest("base64url");
}

export async function readMappingTimeline({
    db,
    conversationSlugId,
    checkpointSlugId,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    checkpointSlugId?: string;
}) {
    const retained = await fetchAnalysisCheckpointsByConversationSlugId({
        db,
        conversationSlugId,
    });
    let checkpointViewSnapshotId: number | undefined;
    const checkpoints = retained.map(
        ({ conversationViewSnapshotId, ...checkpoint }) => {
            const slug = createHash("sha256")
                .update(
                    `mapping-checkpoint:${conversationSlugId}:${String(conversationViewSnapshotId)}`,
                )
                .digest()
                .subarray(0, 16)
                .toString("base64url");
            if (slug === checkpointSlugId)
                checkpointViewSnapshotId = conversationViewSnapshotId;
            return { ...checkpoint, checkpointSlugId: slug };
        },
    );
    if (
        checkpointSlugId !== undefined &&
        checkpointViewSnapshotId === undefined
    )
        throw httpErrors.notFound("Mapping checkpoint not found");
    return { checkpoints, checkpointViewSnapshotId };
}
