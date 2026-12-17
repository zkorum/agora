import { desc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  surveyChoiceCaptureTable as capture,
  surveyChoiceCleanupSweepTable as sweep,
} from "@/shared-backend/schema.js";
import {
  findSurveyChoiceCaptures,
  pruneSurveyChoices,
} from "./surveyChoices.js";

async function lastCaptureId(db: Pick<PostgresJsDatabase, "select">) {
  const [last] = await db
    .select({ id: capture.id })
    .from(capture)
    .orderBy(desc(capture.id))
    .limit(1);
  return last?.id ?? 0;
}

export async function inspectSurveyChoiceSweep({
  db,
  signal,
}: {
  db: PostgresJsDatabase;
  signal: AbortSignal;
}): Promise<"eligible" | "empty" | "stopped"> {
  const throughId = await lastCaptureId(db);
  let afterId = 0;
  while (!signal.aborted) {
    const captures = await findSurveyChoiceCaptures({
      db,
      afterId,
      throughId,
      limit: 64,
    });
    if (captures.length === 0) return "empty";
    for (const { id } of captures) {
      if (signal.aborted) return "stopped";
      if (
        (await pruneSurveyChoices({ db, captureId: id, apply: false })) ===
        "eligible"
      )
        return "eligible";
      afterId = id;
    }
  }
  return "stopped";
}

export async function runSurveyChoiceSweep({
  db,
  signal,
  intervalSeconds,
  force,
}: {
  db: PostgresJsDatabase;
  signal: AbortSignal;
  intervalSeconds: number;
  force: boolean;
}): Promise<SweepOutcome> {
  if (signal.aborted) return { status: "stopped", waitMs: 0 };
  await db.insert(sweep).values({ singleton: true }).onConflictDoNothing();
  while (!signal.aborted) {
    const outcome = await db.transaction<SweepOutcome | "continue">(
      async (tx) => {
        const [state] = await tx
          .select({
            afterId: sweep.afterCaptureId,
            throughId: sweep.throughCaptureId,
            anotherPass: sweep.anotherPass,
            hadErrors: sweep.hadErrors,
            // Use database time for both restart admission and the remaining sleep.
            waitMs:
              sql`greatest(0, ceil(extract(epoch from (${sweep.nextSweepAt} - clock_timestamp())) * 1000))`.mapWith(
                Number
              ),
          })
          .from(sweep)
          .where(eq(sweep.singleton, true))
          .for("update", { skipLocked: true });
        if (!state) return { status: "busy", waitMs: 1000 };
        if (state.throughId === null && state.waitMs > 0 && !force)
          return { status: "not_due", waitMs: state.waitMs };
        const throughId = state.throughId ?? (await lastCaptureId(tx));
        let hadErrors = state.throughId !== null && state.hadErrors;
        const [next] = await findSurveyChoiceCaptures({
          db: tx,
          afterId: state.afterId,
          throughId,
          limit: 1,
        });
        if (!next) {
          // All captures get a turn before a large capture gets a second page.
          // Keep the original upper bound so incoming captures cannot prolong this sweep.
          if (state.anotherPass) {
            await tx
              .update(sweep)
              .set({ afterCaptureId: 0, anotherPass: false })
              .where(eq(sweep.singleton, true));
            return "continue";
          }
          await tx
            .update(sweep)
            .set({
              afterCaptureId: 0,
              throughCaptureId: null,
              hadErrors,
              nextSweepAt: sql`clock_timestamp() + make_interval(secs => ${intervalSeconds}::integer)`,
            })
            .where(eq(sweep.singleton, true));
          return {
            status: hadErrors ? "failed" : "done",
            waitMs: intervalSeconds * 1000,
          };
        }

        let anotherPass = state.anotherPass;
        try {
          // The policy runs in a savepoint. A failed root rolls back independently;
          // a crash rolls back its cursor too. No time-based lease is needed.
          const status = await pruneSurveyChoices({
            db: tx,
            captureId: next.id,
            apply: true,
          });
          anotherPass ||= status === "more";
        } catch {
          hadErrors = true;
        }
        await tx
          .update(sweep)
          .set({
            afterCaptureId: next.id,
            throughCaptureId: throughId,
            anotherPass,
            hadErrors,
          })
          .where(eq(sweep.singleton, true));
        return "continue";
      }
    );
    if (outcome !== "continue") return outcome;
    force = false;
  }
  return { status: "stopped", waitMs: 0 };
}

interface SweepOutcome {
  status: "done" | "busy" | "not_due" | "failed" | "stopped";
  waitMs: number;
}
