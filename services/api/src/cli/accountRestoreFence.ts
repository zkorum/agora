import { isAbsolute } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import {
    fenceAccountRestore,
    readAccountInventory,
} from "../service/accountRestoreFence.js";

async function main() {
    const [mode] = z
        .tuple([z.enum(["check-source", "replay", "verify"])])
        .parse(process.argv.slice(2));
    const env = z
        .object({
            ACCOUNT_DELETION_JOURNAL: z.string().refine(isAbsolute),
            ACCOUNT_DELETION_JOURNAL_ID: z.uuid(),
            ACCOUNT_DELETION_MANIFEST_SHA256: z
                .string()
                .regex(/^[0-9a-f]{64}$/),
            ACCOUNT_FENCE_CONNECTION_STRING: z.string().min(1),
            ACCOUNT_FENCE_DATABASE: z.string().min(1),
            ACCOUNT_FENCE_SCOPE: z.literal(
                mode === "check-source" ? "frozen-source" : "isolated-restore",
            ),
        })
        .parse(process.env);
    const inventory = await readAccountInventory({
        directory: env.ACCOUNT_DELETION_JOURNAL,
        journalId: env.ACCOUNT_DELETION_JOURNAL_ID,
        manifestDigest: env.ACCOUNT_DELETION_MANIFEST_SHA256,
    });
    const client = postgres(env.ACCOUNT_FENCE_CONNECTION_STRING, {
        onnotice: () => undefined,
        max: 1,
        connect_timeout: 10,
        connection: {
            TimeZone: "UTC",
            statement_timeout: 30000,
            lock_timeout: 5000,
            default_transaction_read_only: mode !== "replay",
        },
    });
    try {
        if (client.options.database !== env.ACCOUNT_FENCE_DATABASE)
            throw new Error("Unexpected database");
        await fenceAccountRestore({ db: drizzle({ client }), inventory, mode });
    } finally {
        await client.end({ timeout: 5 });
    }
}

try {
    await main();
} catch {
    // The operator uses the exit status, never raw driver or journal errors.
    process.exitCode = 1;
}
