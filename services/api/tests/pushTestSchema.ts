import { pushSchema } from "drizzle-kit/api-postgres";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../src/shared-backend/schema.js";

export async function pushTestSchema(db: NodePgDatabase) {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await (await pushSchema(schema, db)).apply();
}
