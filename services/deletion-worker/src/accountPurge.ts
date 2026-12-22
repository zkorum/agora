import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { beginAccountPurge } from "@/shared-backend/accountLifecycle.js";
import { acceptedAccountDeletion } from "@/shared-backend/accountPurgeEligibility.js";
import { eraseAccountVisits } from "@/shared-backend/participantVisits.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import type { PostgresTransaction } from "@/shared-backend/dbTypes.js";
import {
  accountDeletionReceiptTable as receipt,
  accountPurgeTaskTable as task,
  activitySaveReceiptTable as activityReceipt,
  userTable as account,
} from "@/shared-backend/schema.js";
import { ensureJournalEntry } from "./accountJournal.js";
import { retireParticipation } from "./accountParticipation.js";
import { detachProvenance, erasePrivateData } from "./accountPrivateData.js";

export type Page = {
  db: PostgresTransaction;
  userId: string;
  limit: number;
};

const now = sql`(clock_timestamp() AT TIME ZONE 'UTC')`;
const limit = 100;
type Phase = typeof task.$inferSelect.phase;

async function claim({ db, journalOnly }: { db: PostgresJsDatabase; journalOnly: boolean }) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        userId: task.userId,
        phase: task.phase,
        journalEntryId: task.journalEntryId,
        reason: account.deletionReason,
        acceptedAt: account.deletionRequestedAt,
        startedAt: account.purgeStartedAt,
      })
      .from(task)
      .innerJoin(account, eq(account.id, task.userId))
      .where(
        and(
          acceptedAccountDeletion(),
          journalOnly ? eq(task.phase, "journal") : undefined,
          lte(task.nextAttemptAt, now),
          or(isNull(task.leaseToken), lte(task.leaseExpiresAt, now))
        )
      )
      .orderBy(asc(task.nextAttemptAt), asc(task.userId))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!row?.acceptedAt || !row.reason) return undefined;
    const leaseToken = randomUUID();
    await tx
      .update(task)
      .set({
        leaseToken,
        leaseExpiresAt: sql`${now} + interval '2 minutes'`,
      })
      .where(eq(task.userId, row.userId));
    return { ...row, acceptedAt: row.acceptedAt, reason: row.reason, leaseToken };
  });
}

async function advance(page: Page & { phase: Phase }): Promise<Phase | "done"> {
  switch (page.phase) {
    case "journal":
      return "participation";
    case "participation":
      return (await retireParticipation(page)) ? "participation" : "provenance";
    case "provenance":
      return (await detachProvenance(page)) ? "provenance" : "private_data";
    case "private_data":
      return (await erasePrivateData(page)) ? "private_data" : "finalize";
    case "finalize": {
      const saves = page.db
        .select({ id: activityReceipt.saveId })
        .from(activityReceipt)
        .where(eq(activityReceipt.userId, page.userId))
        .limit(page.limit);
      const removed = await page.db
        .delete(activityReceipt)
        .where(and(eq(activityReceipt.userId, page.userId), inArray(activityReceipt.saveId, saves)));
      if (removed.count >= page.limit) return "finalize";
      await page.db.delete(task).where(eq(task.userId, page.userId));
      const erased = await page.db
        .delete(account)
        .where(and(eq(account.id, page.userId), acceptedAccountDeletion()));
      if (erased.count !== 1) throw new Error("Deletion was not finalized");
      return "done";
    }
  }
}

export async function expireReceipts(db: PostgresJsDatabase) {
  return (
    await db
      .delete(receipt)
      .where(
        inArray(
          receipt.deviceDigest,
          db
            .select({ id: receipt.deviceDigest })
            .from(receipt)
            .where(lte(receipt.expiresAt, now))
            .orderBy(receipt.expiresAt)
            .limit(limit)
        )
      )
  ).count;
}

export async function runAccountPage({
  db,
  directory,
  journalId,
  journalOnly,
  valkey,
}: {
  db: PostgresJsDatabase;
  directory: string;
  journalId: string;
  journalOnly: boolean;
  valkey: Valkey | undefined;
}): Promise<{ phase: Phase | "idle" | "lost" | "done" } | { phase: "failed"; error: unknown }> {
  const work = await claim({ db, journalOnly });
  if (!work) return { phase: "idle" };
  const owned = and(eq(task.userId, work.userId), eq(task.leaseToken, work.leaseToken));
  const release = { leaseToken: null, leaseExpiresAt: null };
  try {
    await ensureJournalEntry({ directory, journalId, publish: work.phase === "journal", ...work });
    if (work.phase === "finalize") {
      if (!valkey) throw new Error("Missing account history store");
      await eraseAccountVisits({
        valkey,
        userId: work.userId,
        renewLease: async () => {
          const renewed = await db
            .update(task)
            .set({ leaseExpiresAt: sql`${now} + interval '2 minutes'` })
            .where(and(owned, eq(task.phase, "finalize"), gt(task.leaseExpiresAt, now)));
          if (renewed.count !== 1) throw new Error("Account purge lease lost");
        },
      });
    }
    const phase = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ id: task.userId })
        .from(task)
        .innerJoin(account, eq(task.userId, account.id))
        .where(
          and(
            owned,
            eq(task.phase, work.phase),
            acceptedAccountDeletion(),
            eq(account.deletionReason, work.reason),
            eq(account.deletionRequestedAt, work.acceptedAt),
            eq(task.journalEntryId, work.journalEntryId),
            work.startedAt === null
              ? isNull(account.purgeStartedAt)
              : isNotNull(account.purgeStartedAt),
            gt(task.leaseExpiresAt, now)
          )
        )
        .for("update");
      if (!locked) return "lost";
      if (
        work.phase !== "journal" &&
        !work.startedAt &&
        !(await beginAccountPurge({ db: tx, userId: work.userId }))
      ) {
        throw new Error("Missing deletion acceptance");
      }
      const next = await advance({ db: tx, userId: work.userId, phase: work.phase, limit });
      if (next !== "done") {
        await tx
          .update(task)
          .set({
            ...release,
            phase: next,
            nextAttemptAt: now,
            failureCount: 0,
          })
          .where(owned);
      }
      return next;
    });
    return { phase };
  } catch (error) {
    await db
      .update(task)
      .set({
        ...release,
        failureCount: sql`${task.failureCount} + 1`,
        nextAttemptAt: sql`${now} + interval '30 seconds' * power(2, least(6, ${task.failureCount}))`,
      })
      .where(owned);
    return { phase: "failed", error };
  }
}
