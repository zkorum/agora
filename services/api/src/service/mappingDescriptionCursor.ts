import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import type { AnalysisFrameKey } from "@/shared/types/dto.js";

// The timestamp narrows the indexed lookup to one second. Multiple views and
// candidates can share it, so match the digest of the exact published frame.
// This identifies a frame, never a permission to read it.
export function mappingDescriptionCursor({
    conversationSlugId,
    frameKey,
    createdAt,
}: {
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    createdAt: Date;
}) {
    const digest = createHash("sha256")
        .update(
            JSON.stringify([
                "mapping-descriptions",
                conversationSlugId,
                frameKey.mode,
                frameKey.conversationViewSnapshotId,
                frameKey.analysisSnapshotId,
                frameKey.candidateId,
            ]),
        )
        .digest("base64url");
    return `${frameKey.mode}_${String(createdAt.getTime())}_${digest}`;
}

export function parseMappingDescriptionCursor(cursor: string) {
    const match = /^(live|checkpoint)_(\d{1,13})_[\w-]{43}$/.exec(cursor);
    if (!match) throw httpErrors.badRequest("Invalid description cursor");
    const mode: AnalysisFrameKey["mode"] =
        match[1] === "live" ? "live" : "checkpoint";
    return { cursor, mode, createdAt: new Date(Number(match[2])) };
}
