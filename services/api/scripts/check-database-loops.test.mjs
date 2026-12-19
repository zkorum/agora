import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { repeatedReads } from "./check-database-loops.mjs";

test("flags item reads, including spread lists, without reporting fixed tables or batches", () => {
    const source = ts.createSourceFile(
        "sample.ts",
        `async function load(ids) {
        const tables = [a, b] as const;
        for (const table of tables) await db.select().from(table);
        for (const batch of chunks(ids)) await db.select().from(a).where(inArray(a.id, batch));
        for (const id of ids) await db.select().from(a).where(eq(a.id, id));
        for (const id of [...ids]) await tx.query.a.findFirst();
        for (const id of ids) await db.select().from(a).for("update");
        for (const id of ids) enqueue(async () => await db.select().from(b));
        for (const id of ids) for (const table of [a, b]) await db.select().from(table);
    }`,
        ts.ScriptTarget.Latest,
    );
    assert.deepEqual(repeatedReads(source), [5, 6, 9]);
});

test("reports per-item queries even when parallelized, excluding insert-selects", () => {
    const source = ts.createSourceFile(
        "sample.ts",
        `async function load(ids) {
        for (let i = 0; i < ids.length; i++) await db.$count(a, eq(a.id, ids[i]));
        await Promise.all(ids.map(id => tx.query.a.findFirst({where: {id}})));
        ids.forEach(async id => { await db.selectDistinctOn([a.id]).from(a); });
        for (const id of ids) {
            await Promise.all([db.select().from(a), read(id)]);
            await db.insert(b).select(db.select().from(a));
            await db.update(b).set({n: db.$count(a)});
        }
        for (let attempt = 1; ; attempt++) {
            if (await db.$count(a)) break;
        }
    }`,
        ts.ScriptTarget.Latest,
    );
    assert.deepEqual(repeatedReads(source), [2, 3, 4, 6]);
});
