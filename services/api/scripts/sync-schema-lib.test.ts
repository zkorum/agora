import { describe, it, expect } from "vitest";
import {
    type Column,
    parseServiceAnnotations,
    filterTablesForService,
    parseSqlTables,
    parseEnums,
    mapSqlType,
    toPascalCase,
    toPythonEnumMember,
    generateSqlAlchemyModels,
    assertParsedTablesForService,
} from "./sync-schema-lib.js";

function getParsedColumns(result: Map<string, Column[]>, tableName: string) {
    const columns = result.get(tableName);
    expect(columns).toBeDefined();
    if (columns === undefined) {
        throw new Error(`Missing parsed table ${tableName}`);
    }
    return columns;
}

// === parseServiceAnnotations ===

describe("parseServiceAnnotations", () => {
    it("parses single annotation", () => {
        const input = `/** @service scoring-worker, api */
export const fooTable = pgTable("foo", {`;
        const result = parseServiceAnnotations(input);
        expect(result.get("foo")).toEqual(new Set(["scoring-worker", "api"]));
    });

    it("handles comments between annotation and pgTable", () => {
        const input = `/** @service worker */
// Some comment about the table
export const barTable = pgTable("bar", {`;
        const result = parseServiceAnnotations(input);
        expect(result.get("bar")).toEqual(new Set(["worker"]));
    });

    it("merges adjacent service annotations for one table", () => {
        const input = `/** @service shared-analysis-worker */
/** @service import-worker */
export const opinionModerationTable = pgTable("opinion_moderation", {`;
        const result = parseServiceAnnotations(input);
        expect(result.get("opinion_moderation")).toEqual(
            new Set(["shared-analysis-worker", "import-worker"]),
        );
    });

    it("returns empty map when no annotations", () => {
        const input = `export const fooTable = pgTable("foo", {`;
        expect(parseServiceAnnotations(input).size).toBe(0);
    });

    it("parses multiple annotations", () => {
        const input = `/** @service a, b */
export const t1 = pgTable("table_one", {
});

/** @service c */
export const t2 = pgTable("table_two", {`;
        const result = parseServiceAnnotations(input);
        expect(result.size).toBe(2);
        expect(result.get("table_one")).toEqual(new Set(["a", "b"]));
        expect(result.get("table_two")).toEqual(new Set(["c"]));
    });
});

describe("filterTablesForService", () => {
    it("filters to matching service", () => {
        const annotations = new Map([
            ["t1", new Set(["a", "b"])],
            ["t2", new Set(["b", "c"])],
            ["t3", new Set(["a"])],
        ]);
        expect(filterTablesForService(annotations, "b")).toEqual(
            new Set(["t1", "t2"]),
        );
    });
});

// === parseSqlTables ===

describe("parseSqlTables", () => {
    it("preserves composite primary keys for sparse QV allocation ORM identity", () => {
        const sql = `CREATE TABLE "qv_allocation" (
            "version_id" uuid NOT NULL,
            "item_id" integer NOT NULL,
            "votes" smallint NOT NULL,
            CONSTRAINT "qv_allocation_pk" PRIMARY KEY("version_id", "item_id")
        );`;
        const tables = parseSqlTables(sql, new Set(["qv_allocation"]));
        expect(
            getParsedColumns(tables, "qv_allocation")
                .filter((column) => column.isPrimaryKey)
                .map((column) => column.name),
        ).toEqual(["version_id", "item_id"]);
        const output = generateSqlAlchemyModels({
            tables,
            enums: new Map(),
            service: "credit-voting-worker",
        });
        expect(output).toContain(
            "version_id: Mapped[uuid_pkg.UUID] = mapped_column(Uuid, primary_key=True)",
        );
        expect(output).toContain(
            "item_id: Mapped[int] = mapped_column(Integer, primary_key=True)",
        );
    });
    it("parses a simple table", () => {
        const sql = `CREATE TABLE "items" (
    "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
    "name" varchar(100) NOT NULL,
    "score" real NOT NULL
);`;
        const result = parseSqlTables(sql, new Set(["items"]));
        const cols = getParsedColumns(result, "items");
        expect(cols).toHaveLength(3);

        expect(cols[0].name).toBe("id");
        expect(cols[0].sqlType).toBe("integer");
        expect(cols[0].hasDefault).toBe(true);
        expect(cols[0].nullable).toBe(true); // no NOT NULL on PK identity

        expect(cols[1].name).toBe("name");
        expect(cols[1].sqlType).toBe("varchar(100)");
        expect(cols[1].nullable).toBe(false);

        expect(cols[2].name).toBe("score");
        expect(cols[2].sqlType).toBe("real");
    });

    it("skips tables not in allowedTables", () => {
        const sql = `CREATE TABLE "wanted" ("id" integer NOT NULL);
CREATE TABLE "unwanted" ("id" integer NOT NULL);`;
        const result = parseSqlTables(sql, new Set(["wanted"]));
        expect(result.size).toBe(1);
        expect(result.has("wanted")).toBe(true);
    });

    it("parses DEFAULT values", () => {
        const sql = `CREATE TABLE "t" (
    "active" boolean DEFAULT false NOT NULL,
    "count" integer DEFAULT 0 NOT NULL
);`;
        const result = parseSqlTables(sql, new Set(["t"]));
        const cols = getParsedColumns(result, "t");
        expect(cols[0].hasDefault).toBe(true);
        expect(cols[0].defaultValue).toBe("false");
        expect(cols[1].defaultValue).toBe("0");
    });

    it("parses nullable columns", () => {
        const sql = `CREATE TABLE "t" (
    "required" integer NOT NULL,
    "optional" integer
);`;
        const result = parseSqlTables(sql, new Set(["t"]));
        const cols = getParsedColumns(result, "t");
        expect(cols[0].nullable).toBe(false);
        expect(cols[1].nullable).toBe(true);
    });

    it("parses text[] array type", () => {
        const sql = `CREATE TABLE "t" (
    "tags" text[] NOT NULL
);`;
        const cols = getParsedColumns(parseSqlTables(sql, new Set(["t"])), "t");
        expect(cols[0].sqlType).toBe("text[]");
    });

    it("parses quoted enum type, jsonb, uuid, and timestamp columns", () => {
        const sql = `CREATE TABLE "t" (
    "status" "my_enum" NOT NULL,
    "data" jsonb NOT NULL,
    "uid" uuid NOT NULL,
    "created_at" timestamp (0) NOT NULL
);`;
        const cols = getParsedColumns(parseSqlTables(sql, new Set(["t"])), "t");
        expect(cols[0].sqlType).toBe('"my_enum"');
        expect(cols[1].sqlType).toBe("jsonb");
        expect(cols[2].sqlType).toBe("uuid");
        expect(cols[3].sqlType).toMatch(/^timestamp/);
    });

    it("skips CONSTRAINT lines", () => {
        const sql = `CREATE TABLE "t" (
    "id" integer NOT NULL,
    CONSTRAINT "t_pkey" PRIMARY KEY ("id")
);`;
        const cols = getParsedColumns(parseSqlTables(sql, new Set(["t"])), "t");
        expect(cols).toHaveLength(1);
        expect(cols[0].name).toBe("id");
    });

    it("keeps UUID types when a named unique constraint is inline", () => {
        const sql = `CREATE TABLE "qv_response" (
    "participant_id" uuid NOT NULL CONSTRAINT "qv_response_participant_unique" UNIQUE
);`;
        const columns = getParsedColumns(
            parseSqlTables(sql, new Set(["qv_response"])),
            "qv_response",
        );
        expect(columns[0]).toMatchObject({
            name: "participant_id",
            sqlType: "uuid",
            nullable: false,
        });
    });

    it("does not include named constraints in column defaults", () => {
        const columns = getParsedColumns(
            parseSqlTables(
                `CREATE TABLE "items" (
    "id" uuid DEFAULT gen_random_uuid() CONSTRAINT "items_id_unique" UNIQUE
);`,
                new Set(["items"]),
            ),
            "items",
        );
        expect(columns[0]).toMatchObject({
            sqlType: "uuid",
            hasDefault: true,
            defaultValue: "gen_random_uuid()",
        });
    });
});

describe("assertParsedTablesForService", () => {
    it("allows all tagged tables to be parsed", () => {
        expect(() => {
            assertParsedTablesForService({
                allowedTables: new Set(["wanted"]),
                parsedTables: new Map([["wanted", []]]),
                service: "worker",
            });
        }).not.toThrow();
    });

    it("throws when SQL export parsed no tagged tables", () => {
        expect(() => {
            assertParsedTablesForService({
                allowedTables: new Set(["wanted"]),
                parsedTables: new Map(),
                service: "worker",
            });
        }).toThrow(/Parsed 0 table\(s\).*worker.*tagged table/);
    });

    it("throws when SQL export is missing some tagged tables", () => {
        expect(() => {
            assertParsedTablesForService({
                allowedTables: new Set(["present", "missing"]),
                parsedTables: new Map([["present", []]]),
                service: "worker",
            });
        }).toThrow(/missing tagged table\(s\).*missing/);
    });
});

// === parseEnums ===

describe("parseEnums", () => {
    it("parses enum with public schema prefix", () => {
        const sql = `CREATE TYPE "public"."status" AS ENUM('active', 'inactive');`;
        const result = parseEnums(sql);
        expect(result.get("status")).toEqual(["active", "inactive"]);
    });

    it("parses enum without public prefix", () => {
        const sql = `CREATE TYPE "color" AS ENUM('red', 'blue');`;
        const result = parseEnums(sql);
        expect(result.get("color")).toEqual(["red", "blue"]);
    });

    it("parses multiple enums", () => {
        const sql = `CREATE TYPE "public"."a" AS ENUM('x');
CREATE TYPE "public"."b" AS ENUM('y', 'z');`;
        const result = parseEnums(sql);
        expect(result.size).toBe(2);
    });
});

// === mapSqlType ===

describe("mapSqlType", () => {
    const noEnums = new Map<string, string[]>();

    it("maps varchar to String", () => {
        expect(mapSqlType("varchar(8)", noEnums)).toEqual({
            pyType: "str",
            saType: "String(8)",
        });
    });

    it("maps varchar without length to String(255)", () => {
        expect(mapSqlType("varchar", noEnums)).toEqual({
            pyType: "str",
            saType: "String(255)",
        });
    });

    it("maps text[] to ARRAY(Text)", () => {
        expect(mapSqlType("text[]", noEnums)).toEqual({
            pyType: "list[str]",
            saType: 'ARRAY(Text).with_variant(JSON(), "sqlite")',
        });
    });

    it("maps jsonb to JSON/Any", () => {
        expect(mapSqlType("jsonb", noEnums)).toEqual({
            pyType: "Any",
            saType: "JSON(none_as_null=True)",
        });
    });

    it("maps uuid", () => {
        expect(mapSqlType("uuid", noEnums)).toEqual({
            pyType: "uuid_pkg.UUID",
            saType: "Uuid",
        });
    });

    it("maps boolean", () => {
        expect(mapSqlType("boolean", noEnums)).toEqual({
            pyType: "bool",
            saType: "Boolean",
        });
    });

    it("maps smallint to Integer", () => {
        expect(mapSqlType("smallint", noEnums)).toEqual({
            pyType: "int",
            saType: "Integer",
        });
    });

    it("maps timestamp with precision", () => {
        expect(mapSqlType("timestamp (0)", noEnums)).toEqual({
            pyType: "datetime",
            saType: "DateTime",
        });
    });

    it("maps quoted enum type", () => {
        const enums = new Map([["my_status", ["a", "b"]]]);
        expect(mapSqlType('"my_status"', enums)).toEqual({
            pyType: "MyStatus",
            saType: 'SaEnum(MyStatus, name="my_status", values_callable=_enum_values, native_enum=True)',
        });
    });

    it("maps integer[] to ARRAY(Integer)", () => {
        expect(mapSqlType("integer[]", noEnums)).toEqual({
            pyType: "list[int]",
            saType: 'ARRAY(Integer).with_variant(JSON(), "sqlite")',
        });
    });

    it("maps text to Text", () => {
        expect(mapSqlType("text", noEnums)).toEqual({
            pyType: "str",
            saType: "Text",
        });
    });

    it("maps bigint to BigInteger", () => {
        expect(mapSqlType("bigint", noEnums)).toEqual({
            pyType: "int",
            saType: "BigInteger",
        });
    });

    it("maps bytea to LargeBinary", () => {
        expect(mapSqlType("bytea", noEnums)).toEqual({
            pyType: "bytes",
            saType: "LargeBinary",
        });
    });

    it("falls back to JSON for unknown types", () => {
        expect(mapSqlType("geometry", noEnums)).toEqual({
            pyType: "Any",
            saType: "JSON",
        });
    });
});

// === toPascalCase ===

describe("toPascalCase", () => {
    it("converts snake_case", () => {
        expect(toPascalCase("ranking_score_entity")).toBe("RankingScoreEntity");
    });

    it("handles single word", () => {
        expect(toPascalCase("conversation")).toBe("Conversation");
    });
});

describe("toPythonEnumMember", () => {
    it("replaces hyphens with underscores", () => {
        expect(toPythonEnumMember("devconnect-2025")).toBe("devconnect_2025");
    });

    it("normalizes mixed-case values", () => {
        expect(toPythonEnumMember("zh-Hant")).toBe("zh_hant");
    });

    it("suffixes Python keywords", () => {
        expect(toPythonEnumMember("pass")).toBe("pass_");
    });
});

// === generateSqlAlchemyModels ===

describe("generateSqlAlchemyModels", () => {
    it("generates valid output for a simple table", () => {
        const tables = new Map([
            [
                "items",
                [
                    {
                        name: "id",
                        sqlType: "integer",
                        nullable: true,
                        hasDefault: true,
                        defaultValue: null,
                        isPrimaryKey: true,
                    },
                    {
                        name: "name",
                        sqlType: "varchar(100)",
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                    {
                        name: "score",
                        sqlType: "real",
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);
        const output = generateSqlAlchemyModels({
            tables,
            enums: new Map(),
            service: "test",
        });

        expect(output).toContain("class Items(Base):");
        expect(output).toContain('__tablename__ = "items"');
        expect(output).toContain(
            "id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)",
        );
        expect(output).toContain(
            "name: Mapped[str] = mapped_column(String(100))",
        );
        expect(output).toContain("score: Mapped[float] = mapped_column(Float)");
    });

    it("includes enum class and SaEnum column", () => {
        const enums = new Map([["my_status", ["active", "done"]]]);
        const tables = new Map([
            [
                "t",
                [
                    {
                        name: "status",
                        sqlType: '"my_status"',
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);
        const output = generateSqlAlchemyModels({
            tables,
            enums,
            service: "test",
        });

        expect(output).toContain("class MyStatus(StrEnum):");
        expect(output).toContain('    active = "active"');
        expect(output).toContain('    done = "done"');
        expect(output).toContain(
            'SaEnum(MyStatus, name="my_status", values_callable=_enum_values, native_enum=True)',
        );
        expect(output).toContain(
            "def _enum_values(enum_cls: type[StrEnum]) -> list[str]:",
        );
    });

    it("rejects enum values with duplicate Python member names", () => {
        const enums = new Map([["my_status", ["zh-Hant", "zh_hant"]]]);
        const tables = new Map([
            [
                "t",
                [
                    {
                        name: "status",
                        sqlType: '"my_status"',
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);

        expect(() =>
            generateSqlAlchemyModels({
                tables,
                enums,
                service: "test",
            }),
        ).toThrow(/both generate Python member zh_hant/);
    });

    it("breaks long lines", () => {
        const enums = new Map([
            [
                "conversation_view_snapshot_checkpoint_reason",
                ["value_one", "value_two"],
            ],
        ]);
        const tables = new Map([
            [
                "t",
                [
                    {
                        name: "very_long_column_name",
                        sqlType:
                            '"conversation_view_snapshot_checkpoint_reason"',
                        nullable: true,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);
        const output = generateSqlAlchemyModels({
            tables,
            enums,
            service: "test",
        });

        // No line should exceed 100 chars
        for (const line of output.split("\n")) {
            expect(line.length).toBeLessThanOrEqual(100);
        }
    });

    it("puts datetime and uuid as runtime imports (SQLAlchemy needs them)", () => {
        const tables = new Map([
            [
                "t",
                [
                    {
                        name: "ts",
                        sqlType: "timestamp",
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                    {
                        name: "uid",
                        sqlType: "uuid",
                        nullable: false,
                        hasDefault: false,
                        defaultValue: null,
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);
        const output = generateSqlAlchemyModels({
            tables,
            enums: new Map(),
            service: "test",
        });

        // Must be runtime imports (NOT in TYPE_CHECKING)
        // SQLAlchemy evals Mapped[] annotations at class definition time
        expect(output).toContain("from datetime import datetime");
        expect(output).toContain("import uuid as uuid_pkg");
        expect(output).not.toContain("if TYPE_CHECKING:");
    });

    it("generates server_default for boolean and integer defaults", () => {
        const tables = new Map([
            [
                "t",
                [
                    {
                        name: "active",
                        sqlType: "boolean",
                        nullable: false,
                        hasDefault: true,
                        defaultValue: "false",
                        isPrimaryKey: false,
                    },
                    {
                        name: "count",
                        sqlType: "integer",
                        nullable: false,
                        hasDefault: true,
                        defaultValue: "0",
                        isPrimaryKey: false,
                    },
                ],
            ],
        ]);
        const output = generateSqlAlchemyModels({
            tables,
            enums: new Map(),
            service: "test",
        });

        expect(output).toContain('server_default=text("false")');
        expect(output).toContain('server_default="0"');
    });

    it("preserves random UUID defaults for Python insertions", () => {
        const output = generateSqlAlchemyModels({
            tables: new Map([
                [
                    "conversation",
                    [
                        {
                            name: "vote_buffer_epoch",
                            sqlType: "uuid",
                            nullable: false,
                            hasDefault: true,
                            defaultValue: "gen_random_uuid()",
                            isPrimaryKey: false,
                        },
                    ],
                ],
            ]),
            enums: new Map(),
            service: "test",
        });
        expect(output).toContain("default=uuid_pkg.uuid4");
    });

    it("preserves the permanent slug ID default for Python insertions", () => {
        const tables = parseSqlTables(
            `
            CREATE TABLE "project" (
                "slug_id" varchar(22) DEFAULT rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=') NOT NULL
            );
            `,
            new Set(["project"]),
        );
        const output = generateSqlAlchemyModels({
            tables,
            enums: new Map(),
            service: "test",
        });
        expect(output).toContain("from secrets import token_urlsafe");
        expect(output).toContain("default=lambda: token_urlsafe(16)");
    });

    it.each([
        { defaultValue: "'closing'", expected: "closing" },
        { defaultValue: "'live'::text", expected: "live" },
        { defaultValue: "'it''s frozen'", expected: "it's frozen" },
        { defaultValue: "''", expected: "" },
    ])(
        "preserves literal text default $defaultValue",
        ({ defaultValue, expected }) => {
            const output = generateSqlAlchemyModels({
                tables: new Map([
                    [
                        "checkpoint",
                        [
                            {
                                name: "input_mode",
                                sqlType: "text",
                                nullable: false,
                                hasDefault: true,
                                defaultValue,
                                isPrimaryKey: false,
                            },
                        ],
                    ],
                ]),
                enums: new Map(),
                service: "test",
            });
            expect(output).toContain(
                `server_default=${JSON.stringify(expected)}`,
            );
        },
    );

    it("does not turn a SQL text expression into a string default", () => {
        const output = generateSqlAlchemyModels({
            tables: new Map([
                [
                    "checkpoint",
                    [
                        {
                            name: "input_mode",
                            sqlType: "text",
                            nullable: false,
                            hasDefault: true,
                            defaultValue: "lower('CLOSING')",
                            isPrimaryKey: false,
                        },
                    ],
                ],
            ]),
            enums: new Map(),
            service: "test",
        });
        expect(output).not.toContain("server_default");
    });

    it("includes header comment", () => {
        const output = generateSqlAlchemyModels({
            tables: new Map([
                [
                    "t",
                    [
                        {
                            name: "id",
                            sqlType: "integer",
                            nullable: false,
                            hasDefault: false,
                            defaultValue: null,
                            isPrimaryKey: false,
                        },
                    ],
                ],
            ]),
            enums: new Map(),
            service: "my-svc",
        });
        expect(output).toContain("# WARNING: GENERATED");
        expect(output).toContain("# Service: my-svc");
    });
});

describe("JSON null codegen", () => {
    it("generates JSON columns that persist None as SQL NULL", () => {
        const output = generateSqlAlchemyModels({
            tables: new Map([
                [
                    "analysis_result",
                    [
                        {
                            name: "raw_output",
                            sqlType: "jsonb",
                            nullable: true,
                            hasDefault: false,
                            defaultValue: null,
                            isPrimaryKey: false,
                        },
                    ],
                ],
            ]),
            enums: new Map(),
            service: "shared-analysis-worker",
        });

        expect(output).toContain("from sqlalchemy import JSON");
        expect(output).toContain(
            "raw_output: Mapped[Any | None] = mapped_column(JSON(none_as_null=True), nullable=True)",
        );
    });
});
