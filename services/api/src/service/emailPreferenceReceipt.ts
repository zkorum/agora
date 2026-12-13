import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { emailPreferenceReceiptTable as receipt } from "@/shared-backend/schema.js";

type Reference = { db: PostgresJsDatabase; reference: string } & (
    | { userId: string }
    | { token: string }
);
function digest(params: Reference) {
    const owner =
        "token" in params
            ? `action:${params.token}`
            : `account:${params.userId}`;
    return createHash("sha256")
        .update(`${owner}:${params.reference}`)
        .digest("hex");
}
export async function recordEmailReceipt(params: Reference) {
    await params.db.insert(receipt).values({ digest: digest(params) });
}
export async function readEmailReceipt(params: Reference) {
    const rows = await getPrimaryDatabase(params.db)
        .select({ at: receipt.createdAt })
        .from(receipt)
        .where(eq(receipt.digest, digest(params)))
        .limit(1);
    return { confirmed: rows.length === 1 };
}
