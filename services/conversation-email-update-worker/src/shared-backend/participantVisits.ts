/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Valkey } from "./valkey.js";

export const visitRetentionSeconds = 30 * 24 * 60 * 60;
export function visitIndex(userId: string) {
    return `participant-history:{${userId}}:recent`;
}
export function visitWriteToken(userId: string) {
    return `${visitIndex(userId)}:write`;
}
export function visitKey({
    userId,
    destination,
}: {
    userId: string;
    destination: string;
}) {
    const digest = createHash("sha256")
        .update(`${userId}:${destination}`)
        .digest("hex");
    return `${visitIndex(userId)}:${digest}`;
}

export async function eraseAccountVisits({
    valkey,
    userId,
    renewLease,
}: {
    valkey: Valkey;
    userId: string;
    renewLease: () => Promise<void>;
}) {
    const index = visitIndex(z.guid().parse(userId));
    await renewLease();
    let renewedAt = performance.now();
    await valkey.unlink([visitWriteToken(userId)]);
    let cursor = "0";
    do {
        if (performance.now() - renewedAt >= 30_000) {
            await renewLease();
            renewedAt = performance.now();
        }
        const [next, keys] = await valkey.scan(cursor, {
            match: `${index}:*`,
            count: 1000,
        });
        if (keys.length) await valkey.unlink(keys);
        cursor = next.toString();
    } while (cursor !== "0");
    await valkey.unlink([index]);
}

const recentActivity = z.object({
    conversationSlugId: z.string(),
    visitedAt: z.number().int(),
});

// Check only the selected activities, never enumerate the recipient's History.
export async function recentActivityVisits({
    valkey,
    userId,
    slugIds,
}: {
    valkey: Valkey | undefined;
    userId: string;
    slugIds: string[];
}) {
    const known = new Set<string>();
    if (!valkey || !slugIds.length) return known;
    try {
        const now = Date.now();
        const keys = slugIds.map((slug) =>
            visitKey({ userId, destination: `activity:${slug}` }),
        );
        for (const raw of await valkey.mget(keys)) {
            if (!raw) continue;
            const entry = recentActivity.safeParse(JSON.parse(raw.toString()));
            if (
                entry.success &&
                entry.data.visitedAt <= now &&
                now - entry.data.visitedAt < visitRetentionSeconds * 1000
            )
                known.add(entry.data.conversationSlugId);
        }
    } catch {
        // History is optional; a cache outage must never widen disclosure or stop delivery.
        known.clear();
    }
    return known;
}
