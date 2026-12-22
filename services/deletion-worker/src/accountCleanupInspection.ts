import { reportCleanupFailure } from "./cleanupLogger.js";
import { asc, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { acceptedAccountDeletion } from "@/shared-backend/accountPurgeEligibility.js";
import { userTable } from "@/shared-backend/schema.js";

// Inspect the primary without claiming work or exporting account identifiers.
// In-progress deletions keep their original deadline, even after a restart.
const connection = z.string().min(1).parse(process.env.DELETION_WORKER_CONNECTION_STRING);
const client = postgres(connection, {
  onnotice: () => undefined,
  max: 1,
  connect_timeout: 10,
  connection: { statement_timeout: 30000, lock_timeout: 5000 },
});
try {
  z.tuple([]).parse(process.argv.slice(2));
  const [oldest] = await drizzle({ client })
    .select({
      // Stored timestamps are UTC without timezone. Measure elapsed time on the
      // database, not the polling host or a DST-sensitive local calendar.
      ageSeconds: sql<number>`extract(epoch from (
        (statement_timestamp() at time zone 'UTC') - ${userTable.deletionRequestedAt}
      ))`.mapWith(Number),
    })
    .from(userTable)
    .where(acceptedAccountDeletion())
    .orderBy(asc(userTable.deletionRequestedAt))
    .limit(1);
  if (!oldest) process.exitCode = 0;
  else if (oldest.ageSeconds >= 15 * 86400) process.exitCode = 6;
  else if (oldest.ageSeconds >= 7 * 86400) process.exitCode = 5;
  else if (oldest.ageSeconds >= 86400) process.exitCode = 4;
  else process.exitCode = 3;
} catch (error) {
  reportCleanupFailure({ job: "accounts", error });
  process.exitCode = 1;
} finally {
  await client.end();
}
