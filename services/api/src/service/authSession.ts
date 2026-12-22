import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    deviceTable,
    realtimeEventOutboxTable,
    userTable,
    retiredDeviceKeyTable,
} from "@/shared-backend/schema.js";
import type { AuthSession } from "@/shared/types/dto-auth.js";
import { nowZeroMs } from "@/shared/util.js";
import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, gt, isNull, ne, notExists, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { getDeviceStatus } from "./authUtil.js";

const authStateChangeReason = z.enum([
    "logout",
    "revoked",
    "logout_all",
    "account_deleted",
    "identity_changed",
    "session_reauthenticated",
]);

export const authStateChangedPayload = z
    .object({
        userIds: z.array(z.uuid()).min(1),
        reason: authStateChangeReason,
    })
    .strict();

type SessionExpiryUpdateDecision =
    | { type: "not_needed" }
    | {
          type: "update";
          expectedExpiry: Date;
          nextExpiry: Date;
      };

export function decideSessionExpiryUpdate({
    now,
    currentExpiry,
    refreshThresholdDays,
    sessionLifetimeDays,
}: {
    now: Date;
    currentExpiry: Date;
    refreshThresholdDays: number;
    sessionLifetimeDays: number;
}): SessionExpiryUpdateDecision {
    const millisecondsPerDay = 24 * 60 * 60 * 1000;
    const daysUntilExpiry =
        (currentExpiry.getTime() - now.getTime()) / millisecondsPerDay;
    const nextExpiry = new Date(
        now.getTime() + sessionLifetimeDays * millisecondsPerDay,
    );
    if (
        daysUntilExpiry >= refreshThresholdDays &&
        currentExpiry <= nextExpiry
    ) {
        return { type: "not_needed" };
    }

    return {
        type: "update",
        expectedExpiry: currentExpiry,
        nextExpiry,
    };
}

function createNewSessionStart({
    now,
    sessionExpiry,
}: {
    now: Date;
    sessionExpiry: Date;
}) {
    return {
        sessionStartedAt: now,
        sessionExpiry,
        updatedAt: now,
    };
}

export async function updateSessionExpiryIfCurrent({
    db,
    didWrite,
    now,
    decision,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    now: Date;
    decision: Extract<SessionExpiryUpdateDecision, { type: "update" }>;
}): Promise<Date | undefined> {
    const primaryDb = getPrimaryDatabase(db);
    // An UPDATE can evaluate its predicate before waiting on a row lock.
    // Lock the observed session first so the clock check runs after the wait.
    const observed = primaryDb.$with("observed_session").as(
        primaryDb
            .select({
                didWrite: deviceTable.didWrite,
                sessionExpiry: deviceTable.sessionExpiry,
            })
            .from(deviceTable)
            .where(
                and(
                    eq(deviceTable.didWrite, didWrite),
                    eq(deviceTable.sessionExpiry, decision.expectedExpiry),
                    gt(deviceTable.sessionExpiry, now),
                ),
            )
            .for("update"),
    );
    const updated = await primaryDb
        .with(observed)
        .update(deviceTable)
        .set({
            sessionExpiry: decision.nextExpiry,
            updatedAt: now,
        })
        .from(observed)
        .where(
            and(
                eq(deviceTable.didWrite, observed.didWrite),
                gt(
                    observed.sessionExpiry,
                    sql`clock_timestamp() AT TIME ZONE 'UTC'`,
                ),
            ),
        )
        .returning({ sessionExpiry: deviceTable.sessionExpiry });
    return updated.at(0)?.sessionExpiry;
}

export async function readRequestDevice({
    db,
    didWrite,
    refreshSession,
    refreshThresholdDays,
    sessionLifetimeDays,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    refreshSession: boolean;
    refreshThresholdDays: number;
    sessionLifetimeDays: number;
}) {
    const now = nowZeroMs();
    const device = { db: getPrimaryDatabase(db), didWrite };
    async function read(at: Date) {
        const status = await getDeviceStatus({ ...device, now: at });
        if (status.isLoggedIn && status.sessionExpiry.getTime() <= Date.now())
            return { ...status, isLoggedIn: false };
        return status;
    }
    const status = await read(now);
    if (!status.isLoggedIn || !refreshSession) return status;

    const decision = decideSessionExpiryUpdate({
        now,
        currentExpiry: status.sessionExpiry,
        refreshThresholdDays,
        sessionLifetimeDays,
    });
    if (decision.type !== "update") return status;
    const sessionExpiry = await updateSessionExpiryIfCurrent({
        ...device,
        now,
        decision,
    });
    // A revocation can win the conditional extension. Authorize against
    // the resulting primary state, never the stale first read.
    if (sessionExpiry === undefined) return await read(nowZeroMs());
    return { ...status, sessionExpiry };
}

interface SessionRow {
    didWrite: string;
    startedAt: Date;
    expiresAt: Date;
}

function toPublicSession(row: SessionRow): AuthSession {
    return {
        didWrite: row.didWrite,
        startedAt: row.startedAt,
        expiresAt: row.expiresAt,
    };
}

function usableDevice(db: PostgresJsDatabase) {
    return notExists(
        db
            .select({ key: retiredDeviceKeyTable.didWrite })
            .from(retiredDeviceKeyTable)
            .where(eq(retiredDeviceKeyTable.didWrite, deviceTable.didWrite)),
    );
}

export async function listActiveSessions({
    db,
    userId,
    currentDidWrite,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    currentDidWrite: string;
    now: Date;
}): Promise<
    | {
          type: "active";
          currentSession: AuthSession;
          otherSessions: AuthSession[];
      }
    | { type: "current_session_revoked" }
> {
    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .select({
            didWrite: deviceTable.didWrite,
            startedAt: deviceTable.sessionStartedAt,
            expiresAt: deviceTable.sessionExpiry,
        })
        .from(deviceTable)
        .where(
            and(
                eq(deviceTable.userId, userId),
                gt(deviceTable.sessionExpiry, now),
                usableDevice(primaryDb),
            ),
        )
        .orderBy(desc(deviceTable.sessionStartedAt));

    const currentRow = rows.find((row) => row.didWrite === currentDidWrite);
    if (currentRow === undefined) {
        return { type: "current_session_revoked" };
    }
    const currentSession = toPublicSession(currentRow);
    const otherSessions = rows
        .filter((row) => row.didWrite !== currentDidWrite)
        .map(toPublicSession);
    return { type: "active", currentSession, otherSessions };
}

async function recordAuthStateChange({
    db,
    userIds,
    reason,
}: {
    db: PostgresJsDatabase;
    userIds: string[];
    reason: z.infer<typeof authStateChangeReason>;
}): Promise<void> {
    const uniqueUserIds = Array.from(new Set(userIds));
    if (uniqueUserIds.length === 0) {
        return;
    }
    const payload = authStateChangedPayload.parse({
        userIds: uniqueUserIds,
        reason,
    });
    await db.insert(realtimeEventOutboxTable).values({
        eventType: "auth_state_changed",
        payload,
    });
}

// Serialize with new logins and other revocations in account → device order.
// The signed request could have lost access while waiting for the account.
async function lockSessionOwner({
    db,
    userId,
    currentDidWrite,
}: {
    db: PostgresJsDatabase;
    userId: string;
    currentDidWrite: string;
}) {
    const accounts = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .for("update");
    if (!accounts.length) throw httpErrors.unauthorized();
    const devices = await db
        .select({ expiry: deviceTable.sessionExpiry })
        .from(deviceTable)
        .where(
            and(
                eq(deviceTable.userId, userId),
                eq(deviceTable.didWrite, currentDidWrite),
                usableDevice(db),
            ),
        )
        .for("update");
    const current = devices.at(0);
    const now = nowZeroMs();
    if (!current || current.expiry <= now) throw httpErrors.unauthorized();
    return now;
}

export async function revokeSession({
    db,
    userId,
    currentDidWrite,
    didWrite,
    expectedStartedAt,
}: {
    db: PostgresJsDatabase;
    userId: string;
    currentDidWrite: string;
    didWrite: string;
    expectedStartedAt?: string;
}): Promise<number> {
    const primaryDb = getPrimaryDatabase(db);
    return await primaryDb.transaction(async (tx) => {
        const now = await lockSessionOwner({ db: tx, userId, currentDidWrite });
        const revoked = await tx
            .update(deviceTable)
            .set({ sessionExpiry: now, updatedAt: now })
            .where(
                and(
                    eq(deviceTable.userId, userId),
                    eq(deviceTable.didWrite, didWrite),
                    ne(deviceTable.didWrite, currentDidWrite),
                    gt(deviceTable.sessionExpiry, now),
                    usableDevice(tx),
                    expectedStartedAt === undefined
                        ? undefined
                        : eq(
                              deviceTable.sessionStartedAt,
                              new Date(expectedStartedAt),
                          ),
                ),
            )
            .returning({ userId: deviceTable.userId });
        await recordAuthStateChange({
            db: tx,
            userIds: revoked.map((row) => row.userId),
            reason: "revoked",
        });
        return revoked.length;
    });
}

export async function revokeAllSessions({
    db,
    userId,
    currentDidWrite,
    operationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    currentDidWrite: string;
    operationId?: string;
}): Promise<number> {
    const primaryDb = getPrimaryDatabase(db);
    return await primaryDb.transaction(async (tx) => {
        const now = await lockSessionOwner({ db: tx, userId, currentDidWrite });
        const count = await revokeAllSessionsWithinTransaction({
            db: tx,
            userId,
            now,
            reason: "logout_all",
        });
        if (operationId !== undefined) {
            await tx
                .update(deviceTable)
                .set({ logoutAllOperationId: operationId })
                .where(eq(deviceTable.didWrite, currentDidWrite));
        }
        return count;
    });
}

export async function readLogoutAllOutcome({
    db,
    didWrite,
    operationId,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    operationId: string;
}) {
    const primary = getPrimaryDatabase(db);
    const receipts = await primary
        .select({ operationId: deviceTable.logoutAllOperationId })
        .from(deviceTable)
        .where(
            and(
                eq(deviceTable.didWrite, didWrite),
                eq(deviceTable.logoutAllOperationId, operationId),
                usableDevice(primary),
            ),
        );
    return { confirmed: receipts.length === 1 };
}

export async function revokeAllSessionsWithinTransaction({
    db,
    userId,
    now,
    reason,
}: {
    db: PostgresJsDatabase;
    userId: string;
    now: Date;
    reason: "logout_all" | "account_deleted" | "revoked";
}): Promise<number> {
    const revoked = await db
        .update(deviceTable)
        .set({ sessionExpiry: now, updatedAt: now })
        .where(
            and(
                eq(deviceTable.userId, userId),
                gt(deviceTable.sessionExpiry, now),
                usableDevice(db),
            ),
        )
        .returning({ userId: deviceTable.userId });
    await recordAuthStateChange({
        db,
        userIds: revoked.map((row) => row.userId),
        reason,
    });
    return revoked.length;
}

export async function revokeCurrentSession({
    db,
    didWrite,
    now,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    now: Date;
}): Promise<number> {
    const primaryDb = getPrimaryDatabase(db);
    return await primaryDb.transaction(async (tx) => {
        const revoked = await tx
            .update(deviceTable)
            .set({ sessionExpiry: now, updatedAt: now })
            .where(
                and(
                    eq(deviceTable.didWrite, didWrite),
                    gt(deviceTable.sessionExpiry, now),
                ),
            )
            .returning({ userId: deviceTable.userId });
        await recordAuthStateChange({
            db: tx,
            userIds: revoked.map((row) => row.userId),
            reason: "logout",
        });
        return revoked.length;
    });
}

export async function recordIdentityChangedUsers({
    db,
    userIds,
}: {
    db: PostgresJsDatabase;
    userIds: string[];
}): Promise<void> {
    await recordAuthStateChange({
        db,
        userIds,
        reason: "identity_changed",
    });
}

export type HardAuthSessionTransition =
    | { type: "credential_upgrade" }
    | { type: "guest_merge" }
    | { type: "new_device"; userAgent: string }
    | { type: "reauthentication" };

export async function lockDeviceCreation({
    tx,
    didWrite,
}: {
    tx: PostgresTransaction;
    didWrite: string;
}) {
    await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-device:${didWrite}`}::text, 0))`,
    );
}

async function startSessionWithinTransaction({
    db,
    userId,
    didWrite,
    transition,
    now,
    sessionExpiry,
}: {
    db: PostgresJsDatabase;
    userId: string;
    didWrite: string;
    transition: HardAuthSessionTransition;
    now: Date;
    sessionExpiry: Date;
}): Promise<void> {
    const users = await db
        .select({ userId: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .for("update");
    if (users.length !== 1) {
        throw new Error("Cannot start a session for an inactive user");
    }

    // Legacy verification uses this transition for both first and additional
    // credentials. Only the first upgrades other guest devices by implication.
    // Classify under the account lock, before the new credential is inserted.
    const reauthenticating =
        transition.type === "reauthentication" ||
        (transition.type === "credential_upgrade" &&
            (await getDeviceStatus({ db, didWrite, now })).isRegistered);
    if (transition.type === "credential_upgrade" && !reauthenticating) {
        const inherited = await db
            .update(deviceTable)
            .set({ sessionExpiry: now, updatedAt: now })
            .where(
                and(
                    eq(deviceTable.userId, userId),
                    gt(deviceTable.sessionExpiry, now),
                    notExists(
                        db
                            .select({ key: retiredDeviceKeyTable.didWrite })
                            .from(retiredDeviceKeyTable)
                            .where(
                                eq(
                                    retiredDeviceKeyTable.didWrite,
                                    deviceTable.didWrite,
                                ),
                            ),
                    ),
                ),
            )
            .returning({ userId: deviceTable.userId });
        await recordAuthStateChange({
            db,
            userIds: inherited.map((row) => row.userId),
            reason: "identity_changed",
        });
    }

    if (transition.type === "new_device") {
        await db.insert(deviceTable).values({
            userId,
            didWrite,
            userAgent: transition.userAgent,
            ...createNewSessionStart({ now, sessionExpiry }),
        });
        return;
    }

    if (reauthenticating) {
        // Provider verification and lock waits can span a logout. Compare
        // expiry with a fresh clock only after acquiring the device lock.
        await db
            .select({ didWrite: deviceTable.didWrite })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite))
            .for("update");
    }
    const sessionStartCondition = reauthenticating
        ? and(
              eq(deviceTable.didWrite, didWrite),
              eq(deviceTable.userId, userId),
              gt(
                  deviceTable.sessionExpiry,
                  new Date(Math.max(now.getTime(), Date.now())),
              ),
          )
        : and(
              eq(deviceTable.didWrite, didWrite),
              eq(deviceTable.userId, userId),
          );
    const started = await db
        .update(deviceTable)
        .set(createNewSessionStart({ now, sessionExpiry }))
        .where(sessionStartCondition)
        .returning({ userId: deviceTable.userId });
    if (started.length !== 1) {
        throw new Error("Cannot start a session for an inactive device");
    }
    if (reauthenticating) {
        await recordAuthStateChange({
            db,
            userIds: [userId],
            reason: "session_reauthenticated",
        });
    }
}

export async function startHardAuthSession({
    db,
    userId,
    didWrite,
    transition,
    now,
    sessionExpiry,
}: {
    db: PostgresJsDatabase;
    userId: string;
    didWrite: string;
    now: Date;
    sessionExpiry: Date;
    transition: HardAuthSessionTransition;
}): Promise<void> {
    const primaryDb = getPrimaryDatabase(db);
    await primaryDb.transaction(async (tx) => {
        await startSessionWithinTransaction({
            db: tx,
            userId,
            didWrite,
            transition,
            now,
            sessionExpiry,
        });
    });
}
