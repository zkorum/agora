import { reportCleanupFailure } from "./cleanupLogger.js";
import { isAbsolute } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { expireReceipts, runAccountPage } from "./accountPurge.js";

async function main() {
  const [mode] = z.tuple([z.enum(["--apply", "--journal-only"])]).parse(process.argv.slice(2));
  const journalOnly = mode === "--journal-only";
  if (!journalOnly) z.literal("true").parse(process.env.ACCOUNT_PURGE_ENABLED);
  const config = z
    .object({
      DELETION_WORKER_CONNECTION_STRING: z.string().min(1),
      ACCOUNT_DELETION_JOURNAL: z.string().refine(isAbsolute),
      ACCOUNT_DELETION_JOURNAL_ID: z.uuid(),
      ACCOUNT_PURGE_PAGE_BUDGET: z.coerce.number().int().min(1).max(1000).default(100),
    })
    .parse(process.env);
  const client = postgres(config.DELETION_WORKER_CONNECTION_STRING, {
    max: 1,
    connect_timeout: 10,
    connection: {
      TimeZone: "UTC",
      statement_timeout: 30000,
      lock_timeout: 5000,
      idle_in_transaction_session_timeout: 30000,
    },
  });
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    const db = drizzle({ client });
    for (let i = 0; i < config.ACCOUNT_PURGE_PAGE_BUDGET && !stopping; i++) {
      const expired = journalOnly ? 0 : await expireReceipts(db);
      if (stopping) break;
      const phase = await runAccountPage({
        db,
        directory: config.ACCOUNT_DELETION_JOURNAL,
        journalId: config.ACCOUNT_DELETION_JOURNAL_ID,
        journalOnly,
      });
      if (phase === "failed") {
        if (process.exitCode !== 1) reportCleanupFailure({ job: "accounts" });
        process.exitCode = 1;
      }
      if (phase === "idle" && !expired) return;
    }
    process.exitCode ??= 4;
  } finally {
    await client.end({ timeout: 5 });
  }
}

try {
  await main();
} catch (error) {
  reportCleanupFailure({ job: "accounts", error });
  process.exitCode = 1;
}
