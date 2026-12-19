import { sql } from "drizzle-orm";

export function anyIdIn(ids: readonly number[]) {
    return sql`any(${sql.param(ids)}::integer[])`;
}

export function* moderationWriteBatches<T>(rows: readonly T[]) {
    const size = 1_000;
    for (let start = 0; start < rows.length; start += size)
        yield rows.slice(start, start + size);
}
