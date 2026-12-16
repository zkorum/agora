import { createHash } from "node:crypto";

// Use the retained anchor, not its replaceable result or its timeline position.
// Slugs are resolved only within the requested conversation's checkpoints.
export function analysisCheckpointSlugId({
    method,
    conversationSlugId,
    snapshotId,
}: {
    method: "mapping" | "comparison";
    conversationSlugId: string;
    snapshotId: number;
}) {
    return createHash("sha256")
        .update(
            `${method}-checkpoint:${conversationSlugId}:${String(snapshotId)}`,
        )
        .digest("base64url")
        .slice(0, 8);
}
