import { reportCleanupFailure } from "./cleanupLogger.js";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import {
  inspectSurveyChoiceSweep,
  runSurveyChoiceSweep,
} from "./surveyChoicesSweep.js";

const [mode, apply] = z
  .union([
    z.tuple([z.literal("run-once")]),
    z.tuple([z.enum(["worker", "run-once"]), z.literal("--apply")]),
  ])
  .parse(process.argv.slice(2));
const env = z
  .object({
    DELETION_WORKER_CONNECTION_STRING: z.string().min(1),
    DELETION_WORKER_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(86400)
      .default(3600),
  })
  .parse(process.env);
const intervalSeconds = env.DELETION_WORKER_INTERVAL_SECONDS;
const client = postgres(env.DELETION_WORKER_CONNECTION_STRING, {
  onnotice: () => undefined,
  max: 1,
  connect_timeout: 10,
  connection: { statement_timeout: 30000, lock_timeout: 5000 },
});
const db = drizzle({ client });
const controller = new AbortController();
const { signal } = controller;
const stop = () => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  if (!apply) {
    const outcome = await inspectSurveyChoiceSweep({ db, signal });
    process.exitCode = { empty: 0, eligible: 3, stopped: 4 }[outcome];
  } else {
    while (!signal.aborted) {
      const outcome = await runSurveyChoiceSweep({
        db,
        signal,
        intervalSeconds,
        force: mode === "run-once",
      });
      if (outcome.status === "failed")
        reportCleanupFailure({ job: "survey", error: outcome.error });
      if (mode === "run-once") {
        process.exitCode = {
          done: 0,
          not_due: 0,
          failed: 1,
          busy: 4,
          stopped: 4,
        }[outcome.status];
        break;
      }
      if (!signal.aborted) await sleep(outcome.waitMs, undefined, { signal });
    }
  }
} catch (error) {
  if (
    !(signal.aborted && error instanceof Error && error.name === "AbortError")
  ) {
    reportCleanupFailure({ job: "survey", error });
    process.exitCode = 1;
  }
} finally {
  await client.end();
  process.off("SIGTERM", stop);
  process.off("SIGINT", stop);
}
