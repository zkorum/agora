import { setTimeout as sleep } from "node:timers/promises";
import { lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import {
  analysisExportVoteSourceTable as source,
  conversationExportDisclosureTable as disclosure,
} from "@/shared-backend/schema.js";
import { reportCleanupFailure } from "./cleanupLogger.js";

const [apply] = z
  .union([z.tuple([]), z.tuple([z.literal("--apply")])])
  .parse(process.argv.slice(2));
const connection = z.string().min(1).parse(process.env.DELETION_WORKER_CONNECTION_STRING);
const client = postgres(connection, {
  onnotice: () => undefined,
  max: 1,
  connect_timeout: 10,
  connection: {
    application_name: "deletion-export-references",
    TimeZone: "UTC",
    statement_timeout: 30000,
    lock_timeout: 5000,
  },
});
const db = drizzle({ client });
let stopping = false;
function stop() {
  stopping = true;
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

async function due() {
  const rows = await db
    .select({ pruneAfter: disclosure.pruneAfter })
    .from(disclosure)
    .where(lte(disclosure.pruneAfter, sql`now()`))
    .limit(1);
  return rows.length > 0;
}

async function pruneBatch() {
  return await db.transaction(async (tx) => {
    const [batch] = await tx.execute<{ ids: unknown }>(
      sql`select public.prepare_export_reference_cleanup()::text[] as ids`
    );
    const ids = z.array(z.string().regex(/^\d+$/)).nullable().parse(batch.ids);
    if (ids === null) return false;
    if (ids.length) {
      const removed = await tx
        .delete(source)
        .where(sql`${source.id} = any(${sql.param(ids)}::bigint[])`);
      if (removed.count !== ids.length)
        throw new Error("Incomplete export reference cleanup");
    }
    return true;
  });
}

async function sweep() {
  const deadline = performance.now() + 10 * 60_000;
  while (!stopping && performance.now() < deadline) {
    if (!(await pruneBatch())) break;
    await sleep(1000);
  }
}

try {
  if (apply) await sweep();
  process.exitCode = stopping ? 4 : (await due()) ? 3 : 0;
} catch (error) {
  reportCleanupFailure({ job: "exportReferences", error });
  process.exitCode = 1;
} finally {
  await client.end();
  process.off("SIGTERM", stop);
  process.off("SIGINT", stop);
}
