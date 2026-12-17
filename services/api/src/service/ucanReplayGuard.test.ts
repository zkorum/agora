import { describe, expect, it, vi } from "vitest";
import type { Valkey } from "@/shared-backend/valkey.js";
import {
    createUcanReplayGuard,
    UcanReplayStoreUnavailable,
} from "./ucanReplayGuard.js";

const proof = {
    encodedUcan: "synthetic-proof",
    expiryUnix: Math.floor(Date.now() / 1000) + 30,
    issuerDid: "did:key:synthetic",
};

describe("UCAN replay protection", () => {
    it("pauses production until the shared store confirms a claim, then rejects duplicates", async () => {
        const valkeyRef: { current: Pick<Valkey, "set"> | undefined } = {
            current: undefined,
        };
        const guard = createUcanReplayGuard({
            environment: "production",
            valkeyRef,
        });
        await expect(guard.checkAndMark(proof)).rejects.toBeInstanceOf(
            UcanReplayStoreUnavailable,
        );

        const set = vi
            .fn<Valkey["set"]>()
            .mockResolvedValueOnce("OK")
            .mockResolvedValueOnce(null);
        valkeyRef.current = { set };
        await expect(guard.checkAndMark(proof)).resolves.toBe(false);
        await expect(guard.checkAndMark(proof)).resolves.toBe(true);
    });

    it("never admits a request on a timeout or unknown store reply", async () => {
        const set = vi
            .fn<Valkey["set"]>()
            .mockRejectedValueOnce(new Error("timeout"))
            .mockResolvedValueOnce("unexpected");
        const guard = createUcanReplayGuard({
            environment: "production",
            valkeyRef: { current: { set } },
        });
        await expect(guard.checkAndMark(proof)).rejects.toBeInstanceOf(
            UcanReplayStoreUnavailable,
        );
        await expect(guard.checkAndMark(proof)).rejects.toBeInstanceOf(
            UcanReplayStoreUnavailable,
        );
    });

    it("still detects repeated proofs in offline development", async ({
        onTestFinished,
    }) => {
        const guard = createUcanReplayGuard({
            environment: "development",
            valkeyRef: { current: undefined },
        });
        onTestFinished(guard.shutdown);
        await expect(guard.checkAndMark(proof)).resolves.toBe(false);
        await expect(guard.checkAndMark(proof)).resolves.toBe(true);
    });

    it("keeps local protection until a complete development reconnect succeeds", async ({
        onTestFinished,
    }) => {
        const guard = createUcanReplayGuard({
            environment: "development",
            valkeyRef: { current: undefined },
        });
        onTestFinished(guard.shutdown);
        const other = { ...proof, encodedUcan: "other-proof" };
        await guard.checkAndMark(proof);
        await guard.checkAndMark(other);
        const set = vi
            .fn<Valkey["set"]>()
            .mockResolvedValueOnce("OK")
            .mockResolvedValueOnce("unexpected");

        await expect(
            guard.syncToValkey({ valkey: { set } }),
        ).rejects.toBeInstanceOf(UcanReplayStoreUnavailable);
        await expect(guard.checkAndMark(proof)).resolves.toBe(true);
        await expect(guard.checkAndMark(other)).resolves.toBe(true);

        set.mockResolvedValueOnce(null).mockResolvedValueOnce("OK");
        await expect(guard.syncToValkey({ valkey: { set } })).resolves.toBe(2);
    });
});
