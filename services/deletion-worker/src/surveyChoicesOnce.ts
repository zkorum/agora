import { reportCleanupFailure } from "./cleanupLogger.js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { pruneSurveyChoices } from "./surveyChoices.js";

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const args = z
  .union([z.tuple([id]), z.tuple([id, z.literal("--apply")])])
  .parse(process.argv.slice(2));
const connection = z
  .string()
  .min(1)
  .parse(process.env.DELETION_WORKER_CONNECTION_STRING);
const client = postgres(connection, { max: 1, onnotice: () => undefined });
try {
  const outcome = await pruneSurveyChoices({
    db: drizzle({ client }),
    captureId: args[0],
    apply: args.length === 2,
  });
  process.exitCode = { done: 0, eligible: 0, retained: 3, more: 4 }[outcome];
} catch (error) {
  reportCleanupFailure({ job: "survey", error });
  process.exitCode = 1;
} finally {
  await client.end();
}
