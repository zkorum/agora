/**
 * UCAN Replay Guard
 *
 * Prevents UCAN token replay attacks by tracking used token hashes.
 * Two modes:
 * - Valkey (production): Atomic SET NX with TTL — cross-instance protection
 * - In-memory (non-production only): single-instance fallback
 */

import { createHash } from "node:crypto";
import { TimeUnit } from "@valkey/valkey-glide";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import type { Environment } from "../app.js";

// Keep a dependency outage distinct from an invalid or already-used proof.
export class UcanReplayStoreUnavailable extends Error {}

type ReplayStore = Pick<Valkey, "set">;

interface UsedUcanEntry {
    expiryUnix: number;
    issuerDid: string;
}

function nowUnix(): number {
    return Math.floor(Date.now() / 1000);
}

async function claimInValkey({
    valkey,
    ucanHash,
    entry,
}: {
    valkey: ReplayStore;
    ucanHash: string;
    entry: UsedUcanEntry;
}): Promise<"claimed" | "duplicate"> {
    const key = `${VALKEY_QUEUE_KEYS.UCAN_USED_PREFIX}${ucanHash}`;
    const ttl = Math.max(entry.expiryUnix - nowUnix(), 1);
    try {
        const result = await valkey.set(key, entry.issuerDid, {
            conditionalSet: "onlyIfDoesNotExist",
            expiry: { type: TimeUnit.Seconds, count: ttl },
        });
        if (result === "OK") return "claimed";
        if (result === null) return "duplicate";
    } catch (cause) {
        // A timeout can mean the write committed. Never retry locally.
        throw new UcanReplayStoreUnavailable("Replay check failed", { cause });
    }
    throw new UcanReplayStoreUnavailable("Unexpected replay response");
}

export interface UcanReplayGuard {
    /**
     * Check if a UCAN has been used before, and mark it as used if not.
     * Returns true if the UCAN is a replay (already used).
     */
    checkAndMark: (params: {
        encodedUcan: string;
        expiryUnix: number;
        issuerDid: string;
    }) => Promise<boolean>;
    syncToValkey: (params: { valkey: ReplayStore }) => Promise<number>;
    shutdown: () => void;
}

interface CreateUcanReplayGuardParams {
    environment: Environment;
    valkeyRef: { readonly current: ReplayStore | undefined };
}

export function createUcanReplayGuard({
    environment,
    valkeyRef,
}: CreateUcanReplayGuardParams): UcanReplayGuard {
    const usedHashes =
        environment === "production"
            ? undefined
            : new Map<string, UsedUcanEntry>();

    let cleanupInterval: ReturnType<typeof setInterval> | undefined;
    if (usedHashes) {
        cleanupInterval = setInterval(() => {
            const now = nowUnix();
            for (const [hash, entry] of usedHashes) {
                if (entry.expiryUnix <= now) {
                    usedHashes.delete(hash);
                }
            }
        }, 10_000);
        cleanupInterval.unref();
    }

    const checkAndMark: UcanReplayGuard["checkAndMark"] = async ({
        encodedUcan,
        expiryUnix,
        issuerDid,
    }) => {
        const valkey = valkeyRef.current;
        const ucanHash = createHash("sha256").update(encodedUcan).digest("hex");
        const previous = usedHashes?.get(ucanHash);
        if (previous && previous.expiryUnix > nowUnix()) return true;

        // Cover small clock differences between API instances.
        const entry = { expiryUnix: expiryUnix + 5, issuerDid };
        if (valkey) {
            const result = await claimInValkey({ valkey, ucanHash, entry });
            return result === "duplicate";
        }
        if (!usedHashes) {
            throw new UcanReplayStoreUnavailable("Replay store unavailable");
        }
        usedHashes.set(ucanHash, entry);
        return false;
    };

    const syncToValkey: UcanReplayGuard["syncToValkey"] = async ({ valkey }) => {
        if (!usedHashes) return 0;
        let syncedCount = 0;

        // The caller only switches stores after the whole sync succeeds.
        // Leave local markers to expire so a partial sync cannot reopen them.
        for (const [ucanHash, entry] of usedHashes) {
            if (entry.expiryUnix <= nowUnix()) continue;
            await claimInValkey({ valkey, ucanHash, entry });
            syncedCount += 1;
        }

        return syncedCount;
    };

    const shutdown = (): void => {
        if (cleanupInterval !== undefined) {
            clearInterval(cleanupInterval);
            cleanupInterval = undefined;
        }
        usedHashes?.clear();
    };

    return { checkAndMark, syncToValkey, shutdown };
}
