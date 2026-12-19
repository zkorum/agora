import test from "node:test";
import { fileURLToPath } from "node:url";
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import {
    noControllerDatabaseAccess,
    noReplicaRowLocks,
} from "./replica-routing.mjs";

test("database boundaries follow typed handles, aliases and saved builders", () => {
    const tester = new RuleTester({
        languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
                projectService: {
                    allowDefaultProject: ["eslint/routing-fixture.ts"],
                },
                tsconfigRootDir: fileURLToPath(new URL("..", import.meta.url)),
            },
        },
    });
    const imports = `
        import { getReplicaDatabase, getPrimaryDatabase, type ReplicaDatabase, type PostgresTransaction } from "../src/shared-backend/db.js";
        import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
        import { pgTable, integer } from "drizzle-orm/pg-core";
        const table = pgTable("routing_fixture", { id: integer() });
        declare const db: PostgresJsDatabase;
        declare const tx: PostgresTransaction;
        declare const reader: ReplicaDatabase;
        type DisplayReader = Pick<PostgresJsDatabase, "select" | "selectDistinct" | "selectDistinctOn" | "$count">;
        declare const renamedReader: DisplayReader;
        declare const mixedReader: ReplicaDatabase | PostgresJsDatabase;
    `;
    tester.run("no-controller-access", noControllerDatabaseAccess, {
        valid: [
            {
                filename: "eslint/routing-fixture.ts",
                code: `${imports}
                register({ db, reader });
                service.select({ db: getPrimaryDatabase(db) });
                const cache = new Map();
                cache.get("key");
                declare const tagged: PostgresJsDatabase & { region: string };
                const { region } = tagged;
                register({ db: tagged, region: tagged.region, tagged: db.tagged });
                const widget = { select() {}, selectDistinct() {}, $count() {} };
                widget.select();`,
            },
        ],
        invalid: [
            {
                filename: "eslint/routing-fixture.ts",
                code: `${imports}
                const alias = reader;
                alias.select().from(table);
                getPrimaryDatabase(db).transaction(fn);
                mixedReader["$count"](table);
                const { execute } = tx;
                const narrow: Pick<PostgresJsDatabase, "select"> = db;
                narrow.select();
                const method = "transaction";
                db[method](fn);
                const relations = db.query;
                db.$with("items");`,
                errors: Array.from({ length: 8 }, () => ({
                    messageId: "serviceRequired",
                })),
            },
        ],
    });
    tester.run("no-replica-row-locks", noReplicaRowLocks, {
        valid: [
            {
                filename: "eslint/routing-fixture.ts",
                code: `${imports}
                getReplicaDatabase(db).select().from(table);
                reader.select().from(table);
                tx.select().from(table).for("update");
                getPrimaryDatabase(db).select().from(table).for("share");
                const writer = getPrimaryDatabase(db);
                writer.select().from(table).for("update");
            `,
            },
        ],
        invalid: [
            {
                filename: "eslint/routing-fixture.ts",
                code: `${imports}
                getReplicaDatabase(db).select().from(table).for("update");
                reader.select().from(table).for("share");
                const alias = reader;
                alias.select().from(table).for("key share");
                const query = alias.select().from(table);
                query.for("no key update");
                const nested = query.where(undefined);
                nested["for"]("update");
                renamedReader.select().from(table).for("share");
                mixedReader.select().from(table).for("update");
                const wrapped = query satisfies object;
                wrapped.for("update");
                reader["select"]().from(table).for("share");
            `,
                errors: Array.from({ length: 9 }, () => ({
                    messageId: "primaryRequired",
                })),
            },
        ],
    });
});
