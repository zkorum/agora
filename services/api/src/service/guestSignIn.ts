import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type {
    guestReviewRequired,
    guestSignInDecision,
    guestSignInOutcome,
} from "@/shared/types/dto-auth.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { lockAccountConversations } from "@/shared-backend/accountContributions.js";
import {
    conversationTable,
    deviceTable,
    emailTable,
    guestSignInTable as attempt,
    phoneTable,
    zkPassportTable,
} from "@/shared-backend/schema.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import { deleteUserAccount } from "./account.js";
import { startHardAuthSession } from "./authSession.js";
import { getDeviceStatus } from "./authUtil.js";
import { lockMergeAccounts, mergeGuestIntoVerifiedUser } from "./merge.js";
import { guestReview } from "./guestReview.js";
import { ensureAddEmailSecurityNotification } from "./notification.js";
import type { ValkeyRef } from "./valkeyRef.js";
import { nowZeroMs } from "@/shared/util.js";

const credentials = {
    email: emailTable,
    phone: phoneTable,
    passport: zkPassportTable,
};
type Outcome = z.infer<typeof guestSignInOutcome>;
type Decision = z.infer<typeof guestSignInDecision>;

/** Called only after the provider proof or single-use OTP has been claimed. */
export async function beginGuestSignIn({
    db,
    didWrite,
    guestUserId,
    userId,
    proof,
    attemptId = randomUUID(),
    now,
}: {
    db: PostgresTransaction;
    didWrite: string;
    guestUserId: string;
    userId: string;
    proof:
        | { method: "email"; email: string }
        | { method: "phone"; phoneHash: string }
        | { method: "passport"; nullifier: string };
    attemptId?: string;
    now: Date;
}): Promise<z.infer<typeof guestReviewRequired>> {
    const { method } = proof;
    const table = credentials[method];
    const match =
        proof.method === "email"
            ? eq(emailTable.email, proof.email)
            : proof.method === "phone"
              ? eq(phoneTable.phoneHash, proof.phoneHash)
              : eq(zkPassportTable.nullifier, proof.nullifier);
    const credential = (
        await db
            .select({ id: table.id })
            .from(table)
            .where(
                and(
                    eq(table.userId, userId),
                    eq(table.isDeleted, false),
                    match,
                ),
            )
    ).at(0);
    if (!credential) throw httpErrors.conflict("Credential changed");
    const review = {
        attemptId,
        guestUserId,
        userId,
        method,
        credentialId: credential.id,
        state: "review",
        expiresAt: new Date(now.getTime() + 5 * 60_000),
    } satisfies Omit<typeof attempt.$inferInsert, "didWrite">;
    // A competing proof can have read guest status before a decision committed.
    // It may replace an unfinished review, never a completed device receipt.
    const saved = await db
        .insert(attempt)
        .values({ didWrite, ...review })
        .onConflictDoUpdate({
            target: attempt.didWrite,
            set: review,
            setWhere: inArray(attempt.state, ["review", "cancelled"]),
        })
        .returning({ id: attempt.attemptId });
    if (!saved.length) throw httpErrors.conflict("Device changed");
    return { success: false, reason: "guest_review", attemptId };
}

// Admission holds a shared account lock through Valkey acceptance. After taking
// both accounts exclusively no new admission can cross this check. Never wait
// for the flusher under these locks: it needs them too. Unavailable cache fails
// closed. HSCAN also sees older deployments' entries without an index backfill.
export async function pendingGuestVotes({
    valkeyRef,
    users,
}: {
    valkeyRef: ValkeyRef;
    users: string[];
}) {
    const valkey = valkeyRef.current;
    if (!valkey) return true;
    for (const userId of users) {
        let cursor = "0";
        do {
            const [next, entries] = await valkey.hscan(
                VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                cursor,
                { match: `${userId}:*`, count: 512 },
            );
            if (entries.length) return true;
            cursor = next;
        } while (cursor !== "0");
    }
    return false;
}

export async function guestSignIn({
    db,
    didWrite,
    attemptId,
    decision,
    valkeyRef,
    sessionLifetimeDays,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    attemptId: string;
    decision?: Decision;
    valkeyRef: ValkeyRef;
    sessionLifetimeDays: number;
}): Promise<Outcome> {
    return await getPrimaryDatabase(db).transaction(
        async (tx): Promise<Outcome> => {
            const key = and(
                eq(attempt.didWrite, didWrite),
                eq(attempt.attemptId, attemptId),
            );
            const row = (
                await tx.select().from(attempt).where(key).for("update")
            ).at(0);
            if (!row || row.expiresAt.getTime() <= Date.now())
                return { kind: "unavailable" };
            const { userId, guestUserId, method, credentialId } = row;
            if (row.state === "cancelled") return { kind: "cancelled" };
            if (!userId) return { kind: "unavailable" };
            if (row.state !== "review") {
                const session = await getDeviceStatus({
                    db: tx,
                    didWrite,
                    now: new Date(),
                });
                if (!session.isLoggedIn || session.userId !== userId)
                    return { kind: "unavailable" };
                if (row.state === "merged" && guestUserId)
                    return { kind: "merged", guestUserId, userId };
                return { kind: "deleted", userId };
            }
            if (decision?.action === "cancel") {
                await tx
                    .update(attempt)
                    .set({
                        state: "cancelled",
                        guestUserId: null,
                        userId: null,
                        credentialId: null,
                    })
                    .where(key);
                return { kind: "cancelled" };
            }
            if (!guestUserId || !credentialId) return { kind: "unavailable" };
            const accounts = { db: tx, guestUserId, verifiedUserId: userId };
            if (await lockMergeAccounts(accounts))
                return { kind: "unavailable" };
            const device = await getDeviceStatus({
                db: tx,
                didWrite,
                now: new Date(),
            });
            if (
                !device.isKnown ||
                device.isRegistered ||
                device.userId !== guestUserId
            )
                return { kind: "unavailable" };
            const table = credentials[method];
            const credential = await tx
                .select({ id: table.id })
                .from(table)
                .where(
                    and(
                        eq(table.id, credentialId),
                        eq(table.userId, userId),
                        eq(table.isDeleted, false),
                    ),
                )
                .for("share");
            if (!credential.length) return { kind: "unavailable" };
            if (
                await pendingGuestVotes({
                    valkeyRef,
                    users: [guestUserId, userId],
                })
            )
                return { kind: "settling" };
            const ids = await lockAccountConversations({
                db: tx,
                userId: guestUserId,
                projectSurveyDestinationId: userId,
            });
            // Never change a close between admission cutoff and original publication.
            const closing = await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(
                    and(
                        inArray(conversationTable.id, ids),
                        eq(conversationTable.isClosed, true),
                        isNull(conversationTable.closedFinalizedAt),
                        isNull(conversationTable.deletedAt),
                        inArray(conversationTable.conversationType, [
                            "polis",
                            "prioritizing",
                        ]),
                    ),
                )
                .limit(1);
            if (closing.length) return { kind: "settling" };
            const review = await guestReview({
                db: tx,
                guestUserId,
                userId,
                attemptId,
            });
            if (review.review !== decision?.review) return review;
            // Session checks use whole seconds. Inherited devices must already
            // be expired at that precision when the new session commits.
            const now = nowZeroMs();
            if (row.expiresAt <= now) return { kind: "unavailable" };
            if (decision.action === "merge") {
                await mergeGuestIntoVerifiedUser({
                    ...accounts,
                    now,
                    didWrite,
                });
            } else {
                const deletion = await deleteUserAccount({
                    db: tx,
                    userId: guestUserId,
                });
                if (!deletion.success)
                    throw httpErrors.conflict("Guest deletion refused");
                const moved = await tx
                    .update(deviceTable)
                    .set({ userId, updatedAt: now })
                    .where(
                        and(
                            eq(deviceTable.didWrite, didWrite),
                            eq(deviceTable.userId, guestUserId),
                        ),
                    )
                    .returning({ id: deviceTable.userId });
                if (!moved.length) throw httpErrors.conflict("Device changed");
            }
            await startHardAuthSession({
                db: tx,
                didWrite,
                userId,
                transition: { type: "guest_merge" },
                now,
                sessionExpiry: new Date(
                    now.getTime() + sessionLifetimeDays * 86_400_000,
                ),
            });
            if (method !== "email")
                await ensureAddEmailSecurityNotification({ db: tx, userId });
            await tx
                .update(attempt)
                .set({
                    state: decision.action === "merge" ? "merged" : "deleted",
                    guestUserId:
                        decision.action === "merge" ? guestUserId : null,
                    credentialId: null,
                    expiresAt: new Date(
                        now.getTime() + sessionLifetimeDays * 86_400_000,
                    ),
                })
                .where(key);
            return decision.action === "merge"
                ? { kind: "merged", guestUserId, userId }
                : { kind: "deleted", userId };
        },
    );
}
