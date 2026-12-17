/**
 * Pure functions for schema codegen: Drizzle schema.ts → SQLAlchemy models.
 *
 * Zero side effects (no file I/O, no process.exit).
 * CLI entrypoint wires I/O to these functions.
 */

export interface Column {
    name: string;
    sqlType: string;
    nullable: boolean;
    hasDefault: boolean;
    defaultValue: string | null;
    isPrimaryKey: boolean;
}

export interface TypeMapping {
    pyType: string;
    saType: string;
}

export function toPascalCase(snake: string): string {
    return snake
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join("");
}

const pythonKeywords = new Set([
    "False",
    "None",
    "True",
    "and",
    "as",
    "assert",
    "async",
    "await",
    "break",
    "class",
    "continue",
    "def",
    "del",
    "elif",
    "else",
    "except",
    "finally",
    "for",
    "from",
    "global",
    "if",
    "import",
    "in",
    "is",
    "lambda",
    "nonlocal",
    "not",
    "or",
    "pass",
    "raise",
    "return",
    "try",
    "while",
    "with",
    "yield",
]);

export function toPythonEnumMember(value: string): string {
    const identifier = value.replace(/-/g, "_");
    const normalizedIdentifier = /[a-z]/.test(identifier)
        ? identifier.toLowerCase()
        : identifier;
    if (pythonKeywords.has(normalizedIdentifier)) {
        return `${normalizedIdentifier}_`;
    }
    return normalizedIdentifier;
}

function assertUniquePythonEnumMembers({
    enumName,
    values,
}: {
    enumName: string;
    values: string[];
}): void {
    const seenValuesByMember = new Map<string, string>();
    for (const value of values) {
        const member = toPythonEnumMember(value);
        const existingValue = seenValuesByMember.get(member);
        if (existingValue !== undefined) {
            throw new Error(
                `Enum ${enumName} values ${existingValue} and ${value} both generate Python member ${member}`,
            );
        }
        seenValuesByMember.set(member, value);
    }
}

export function parseServiceAnnotations(
    schemaTs: string,
): Map<string, Set<string>> {
    const regex =
        /((?:(?:(?:\s*\/\*\*\s*@service\s+[^*]+\*\/)|(?:\s*\/\/[^\n]*))\s*\n)+)\s*export\s+const\s+\w+\s*=\s*pgTable\(\s*"(\w+)"/g;
    const serviceRegex = /\/\*\*\s*@service\s+([^*]+)\*\//g;
    const result = new Map<string, Set<string>>();
    let match;
    while ((match = regex.exec(schemaTs)) !== null) {
        const annotationBlock = match[1];
        const tableName = match[2];
        const services = result.get(tableName) ?? new Set<string>();

        let serviceMatch;
        while ((serviceMatch = serviceRegex.exec(annotationBlock)) !== null) {
            for (const service of serviceMatch[1]
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0)) {
                services.add(service);
            }
        }
        serviceRegex.lastIndex = 0;

        if (services.size > 0) result.set(tableName, services);
    }
    return result;
}

export function filterTablesForService(
    annotations: Map<string, Set<string>>,
    service: string,
): Set<string> {
    const result = new Set<string>();
    for (const [table, services] of annotations) {
        if (services.has(service)) result.add(table);
    }
    return result;
}

export function parseSqlTables(
    sql: string,
    allowedTables: Set<string>,
): Map<string, Column[]> {
    const tableRegex = /CREATE\s+TABLE\s+"(\w+)"\s*\(([\s\S]*?)\);/g;
    const tables = new Map<string, Column[]>();
    let match;
    while ((match = tableRegex.exec(sql)) !== null) {
        const tableName = match[1];
        if (!allowedTables.has(tableName)) continue;
        const compositePrimaryKeys = new Set(
            [...match[2].matchAll(/PRIMARY KEY\s*\(([^)]+)\)/gi)].flatMap(
                (constraint) =>
                    [...constraint[1].matchAll(/"(\w+)"/g)].map(
                        (column) => column[1],
                    ),
            ),
        );
        const columns: Column[] = [];
        for (const line of match[2].split("\n")) {
            const trimmed = line.trim().replace(/,$/, "");
            if (!trimmed || trimmed.startsWith("CONSTRAINT")) continue;
            const colMatch = /^"(\w+)"\s+(.+?)$/.exec(trimmed);
            if (!colMatch) continue;
            // Named inline constraints apply to the column, not its type or
            // default expression. Strip them before parsing either attribute.
            const rest = colMatch[2].replace(/\s+CONSTRAINT\s+.*$/i, "");
            const nullable = !rest.includes("NOT NULL");
            const hasDefault =
                rest.includes("DEFAULT") || rest.includes("GENERATED");
            let defaultValue: string | null = null;
            const defaultMatch = /DEFAULT\s+(.+?)(?:\s+NOT NULL|\s*$)/i.exec(
                rest,
            );
            if (defaultMatch) defaultValue = defaultMatch[1].trim();
            const isPrimaryKey =
                /PRIMARY KEY/i.test(rest) ||
                compositePrimaryKeys.has(colMatch[1]);
            let sqlType = rest
                .replace(/\s+NOT NULL/g, "")
                .replace(/\s+NULL/g, "")
                .replace(/DEFAULT\s+\S+/g, "")
                .replace(/PRIMARY KEY/g, "")
                .replace(/GENERATED ALWAYS AS IDENTITY\s*\([^)]*\)/g, "")
                .replace(/UNIQUE/g, "")
                .trim()
                .replace(/\s+/g, " ")
                .trim();
            if (sqlType.length === 0) sqlType = "integer";
            columns.push({
                name: colMatch[1],
                sqlType,
                nullable,
                hasDefault,
                defaultValue,
                isPrimaryKey,
            });
        }
        if (columns.length > 0) tables.set(tableName, columns);
    }
    return tables;
}

export function assertParsedTablesForService({
    allowedTables,
    parsedTables,
    service,
}: {
    allowedTables: Set<string>;
    parsedTables: Map<string, Column[]>;
    service: string;
}): void {
    if (allowedTables.size === 0) {
        return;
    }

    if (parsedTables.size === 0) {
        throw new Error(
            `[sync-schema] Parsed 0 table(s) for service "${service}" despite ${String(allowedTables.size)} tagged table(s). The SQL export is probably empty or invalid.`,
        );
    }

    const missingTables = Array.from(allowedTables).filter(
        (table) => !parsedTables.has(table),
    );
    if (missingTables.length > 0) {
        throw new Error(
            `[sync-schema] SQL export is missing tagged table(s) for service "${service}": ${missingTables.join(", ")}`,
        );
    }
}

export function parseEnums(sql: string): Map<string, string[]> {
    const regex =
        /CREATE\s+TYPE\s+"(?:public"\.)?"?(\w+)"?\s+AS\s+ENUM\s*\(([^)]+)\)/g;
    const enums = new Map<string, string[]>();
    let match;
    while ((match = regex.exec(sql)) !== null) {
        enums.set(
            match[1],
            match[2].split(",").map((v) => v.trim().replace(/^'|'$/g, "")),
        );
    }
    return enums;
}

export function mapSqlType(
    sqlType: string,
    enums: Map<string, string[]>,
): TypeMapping {
    const stripped = sqlType.replace(/^"|"$/g, "").trim();
    const lower = stripped.toLowerCase();
    if (lower.startsWith("varchar")) {
        const m = /varchar\((\d+)\)/.exec(lower);
        return { pyType: "str", saType: `String(${m ? m[1] : "255"})` };
    }
    // Preserve native PostgreSQL arrays and their values in SQLite worker fixtures.
    if (lower === "text[]")
        return {
            pyType: "list[str]",
            saType: 'ARRAY(Text).with_variant(JSON(), "sqlite")',
        };
    if (lower === "integer[]")
        return {
            pyType: "list[int]",
            saType: 'ARRAY(Integer).with_variant(JSON(), "sqlite")',
        };
    if (lower === "uuid[]")
        return {
            pyType: "list[str]",
            saType: 'ARRAY(Uuid(as_uuid=False)).with_variant(JSON(), "sqlite")',
        };
    if (lower.startsWith("timestamp"))
        return { pyType: "datetime", saType: "DateTime" };
    if (lower === "uuid") return { pyType: "uuid_pkg.UUID", saType: "Uuid" };
    if (lower === "text") return { pyType: "str", saType: "Text" };
    if (lower === "real") return { pyType: "float", saType: "Float" };
    if (lower === "boolean") return { pyType: "bool", saType: "Boolean" };
    if (lower === "smallint" || lower === "smallserial")
        return { pyType: "int", saType: "Integer" };
    if (lower.startsWith("integer") || lower === "serial")
        return { pyType: "int", saType: "Integer" };
    if (lower === "bigint") return { pyType: "int", saType: "BigInteger" };
    if (lower === "bytea") return { pyType: "bytes", saType: "LargeBinary" };
    if (lower.startsWith("numeric") || lower === "double precision")
        return { pyType: "float", saType: "Float" };
    if (lower === "jsonb" || lower === "json")
        return { pyType: "Any", saType: "JSON(none_as_null=True)" };
    for (const [enumName] of enums) {
        if (lower === enumName) {
            const cls = toPascalCase(enumName);
            return {
                pyType: cls,
                saType: `SaEnum(${cls}, name="${enumName}", values_callable=_enum_values, native_enum=True)`,
            };
        }
    }
    return { pyType: "Any", saType: "JSON" };
}

function formatMappedColumnArg({
    arg,
    indent,
}: {
    arg: string;
    indent: string;
}): string {
    if (`${indent}${arg},`.length <= 100) {
        return `${indent}${arg},\n`;
    }

    const enumMatch =
        /^SaEnum\(([^,]+), name="([^"]+)", values_callable=_enum_values, native_enum=True\)$/.exec(
            arg,
        );
    const enumClassName = enumMatch?.[1];
    const enumName = enumMatch?.[2];
    if (enumClassName !== undefined && enumName !== undefined) {
        return (
            `${indent}SaEnum(\n` +
            `${indent}    ${enumClassName},\n` +
            `${indent}    name="${enumName}",\n` +
            `${indent}    values_callable=_enum_values,\n` +
            `${indent}    native_enum=True,\n` +
            `${indent}),\n`
        );
    }

    return `${indent}${arg},\n`;
}

const randomSlugIdSqlDefault =
    "rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=')";
const randomShortSlugIdSqlDefault =
    "rtrim(translate(encode(substr(uuid_send(gen_random_uuid()), 1, 5), 'base64'), '+/', '-_'), '=')";

export function generateSqlAlchemyModels({
    tables,
    enums,
    service,
}: {
    tables: Map<string, Column[]>;
    enums: Map<string, string[]>;
    service: string;
}): string {
    const usedEnums = new Set<string>();
    const usedSaTypes = new Set<string>();
    let needsDatetime = false;
    let needsUuid = false;
    let needsAny = false;
    let needsTokenUrlSafe = false;

    for (const columns of tables.values()) {
        for (const col of columns) {
            const { pyType, saType } = mapSqlType(col.sqlType, enums);
            for (const t of [
                "String",
                "Text",
                "Integer",
                "BigInteger",
                "Float",
                "Boolean",
                "DateTime",
                "Uuid",
                "JSON",
                "ARRAY",
                "LargeBinary",
            ]) {
                if (saType.includes(t)) usedSaTypes.add(t);
            }
            if (pyType === "datetime") needsDatetime = true;
            if (pyType.includes("uuid_pkg")) needsUuid = true;
            if (pyType === "Any") needsAny = true;
            if (col.defaultValue === randomSlugIdSqlDefault || col.defaultValue === randomShortSlugIdSqlDefault)
                needsTokenUrlSafe = true;
            if (
                col.hasDefault &&
                (col.defaultValue === "true" || col.defaultValue === "false")
            )
                usedSaTypes.add("text");
            const lower = col.sqlType
                .replace(/^"|"$/g, "")
                .toLowerCase()
                .trim();
            for (const [enumName] of enums) {
                if (lower === enumName) usedEnums.add(enumName);
            }
        }
    }

    let out = "";
    out += "# WARNING: GENERATED FROM services/shared-backend/src/schema.ts\n";
    out += "# DO NOT MODIFY -- Re-generate with: make sync\n";
    out += `# Service: ${service}\n\n`;
    out += "from __future__ import annotations\n\n";

    // Stdlib imports (sorted: `import` before `from`, then alphabetical)
    // datetime/uuid MUST be runtime imports (not TYPE_CHECKING) because
    // SQLAlchemy evals Mapped[] annotations at class definition time.
    const stdlib: string[] = [];
    if (needsUuid) stdlib.push("import uuid as uuid_pkg");
    if (needsDatetime) stdlib.push("from datetime import datetime");
    if (usedEnums.size > 0) stdlib.push("from enum import StrEnum");
    if (needsTokenUrlSafe) stdlib.push("from secrets import token_urlsafe");
    if (needsAny) stdlib.push("from typing import Any");
    out += stdlib.join("\n") + "\n\n";

    // SQLAlchemy -- separate `Enum as SaEnum` from other imports (ruff isort)
    // Sort constants, classes, then functions (matches ruff isort).
    const saList = Array.from(usedSaTypes).sort((a, b) => {
        const aKind = a === a.toUpperCase() ? 0 : /^[A-Z]/.test(a) ? 1 : 2;
        const bKind = b === b.toUpperCase() ? 0 : /^[A-Z]/.test(b) ? 1 : 2;
        if (aKind !== bKind) return aKind - bKind;
        return a.localeCompare(b);
    });
    if (saList.join(", ").length > 70) {
        out += "from sqlalchemy import (\n";
        for (const t of saList) out += `    ${t},\n`;
        out += ")\n";
    } else {
        out += `from sqlalchemy import ${saList.join(", ")}\n`;
    }
    if (usedEnums.size > 0) {
        out += "from sqlalchemy import Enum as SaEnum\n";
    }
    out +=
        "from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n";

    out += "\n\nclass Base(DeclarativeBase):\n    pass\n";

    if (usedEnums.size > 0) {
        out +=
            "\n\ndef _enum_values(enum_cls: type[StrEnum]) -> list[str]:\n" +
            "    return [member.value for member in enum_cls]\n";
    }

    // Enums
    for (const enumName of usedEnums) {
        const values = enums.get(enumName);
        if (!values) continue;
        assertUniquePythonEnumMembers({ enumName, values });
        out += `\n\nclass ${toPascalCase(enumName)}(StrEnum):\n`;
        for (const v of values)
            out += `    ${toPythonEnumMember(v)} = "${v}"\n`;
    }

    // Models
    for (const [tableName, columns] of tables) {
        out += `\n\nclass ${toPascalCase(tableName)}(Base):\n`;
        out += `    __tablename__ = "${tableName}"\n\n`;
        for (const col of columns) {
            const { pyType, saType } = mapSqlType(col.sqlType, enums);
            // SQLite autogenerates rowids only for the exact INTEGER spelling.
            const mcArgs: string[] = [
                saType === "BigInteger" && col.isPrimaryKey && col.hasDefault
                    ? 'BigInteger().with_variant(Integer, "sqlite")'
                    : saType,
            ];
            const isPk = col.isPrimaryKey;
            if (isPk) {
                mcArgs.push("primary_key=True");
                if (
                    col.hasDefault &&
                    col.sqlType.toLowerCase().includes("integer")
                ) {
                    mcArgs.push("autoincrement=True");
                }
            }
            if (col.nullable && !isPk) mcArgs.push("nullable=True");
            if (col.hasDefault && col.defaultValue !== null) {
                if (
                    col.defaultValue === "true" ||
                    col.defaultValue === "false"
                ) {
                    mcArgs.push(`server_default=text("${col.defaultValue}")`);
                } else if (/^-?\d+$/.test(col.defaultValue)) {
                    mcArgs.push(`server_default="${col.defaultValue}"`);
                } else if (col.defaultValue === randomShortSlugIdSqlDefault) {
                    mcArgs.push("default=lambda: token_urlsafe(5)");
                } else if (col.defaultValue === randomSlugIdSqlDefault) {
                    // Like UUIDs, generate the same URL-safe format for ORM
                    // inserts into SQLite fixtures, where this SQL is unavailable.
                    mcArgs.push("default=lambda: token_urlsafe(16)");
                } else if (pyType === "str") {
                    // Preserve literal text defaults in schema-derived SQLite
                    // fixtures too, without treating arbitrary SQL as a literal.
                    const literal = /^'((?:[^']|'')*)'(?:::text)?$/.exec(
                        col.defaultValue,
                    )?.[1];
                    if (literal !== undefined)
                        mcArgs.push(
                            `server_default=${JSON.stringify(literal.replaceAll("''", "'"))}`,
                        );
                } else if (
                    col.sqlType.toLowerCase() === "uuid" &&
                    col.defaultValue === "gen_random_uuid()"
                ) {
                    // Match PostgreSQL's random UUID default for Python inserts,
                    // including schema-derived SQLite integration fixtures.
                    mcArgs.push("default=uuid_pkg.uuid4");
                }
            }
            const isNullable = col.nullable && !isPk;
            const mapped = isNullable
                ? `Mapped[${pyType} | None]`
                : `Mapped[${pyType}]`;
            const full = `    ${col.name}: ${mapped} = mapped_column(${mcArgs.join(", ")})`;
            if (full.length <= 100) {
                out += `${full}\n`;
            } else if (
                `    ${col.name}: ${mapped} = mapped_column(`.length > 100
            ) {
                out += `    ${col.name}: Mapped[\n`;
                out += `        ${pyType}${isNullable ? " | None" : ""}\n`;
                out += `    ] = mapped_column(\n`;
                for (const arg of mcArgs) {
                    out += formatMappedColumnArg({ arg, indent: "        " });
                }
                out += "    )\n";
            } else {
                out += `    ${col.name}: ${mapped} = mapped_column(\n`;
                for (const arg of mcArgs) {
                    out += formatMappedColumnArg({ arg, indent: "        " });
                }
                out += "    )\n";
            }
        }
    }

    return out;
}
