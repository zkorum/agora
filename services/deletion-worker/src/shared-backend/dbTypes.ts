/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export type PostgresTransaction = Parameters<
    Parameters<PostgresJsDatabase["transaction"]>[0]
>[0];

/**
 * Query-only handle for replica-eligible reads. CTEs and raw execution stay on
 * the primary because SELECT can contain writes. Row locks are checked by lint.
 */
export type ReplicaDatabase = Readonly<
    Pick<
        PostgresJsDatabase,
        "select" | "selectDistinct" | "selectDistinctOn" | "$count"
    >
>;
