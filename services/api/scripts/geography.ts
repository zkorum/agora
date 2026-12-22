import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { ZodSupportedDisplayLanguageCodes } from "../src/shared/languages.js";
import {
    geographicAreaTable as area,
    geographicDatasetTable as dataset,
} from "../src/shared-backend/schema.js";
import {
    geographicArea,
    geographicSearchText,
    type GeographicArea,
    type GeographicLevel,
} from "../src/shared/surveyGeography.js";

const regions = {
    "002": "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG XY XT YT ZA ZM ZW",
    "019": "AG AI AR AW BB BL BM BO BQ BR BS BZ CA CL CO CP CR CU CW DM DO EC FK GD GF GL GP GS GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PM PR PY SR SV SX TC TT US UY VC VE VG VI XE XS",
    "142": "AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK QA SA SG SY TH TJ TL TM TR TW UZ VN XA XB XC XD XG XH XI XL XM XN XO XP XQ XR XU XW XX XZ YE",
    "150": "AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XJ XK",
    "009": "AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS",
    "010": "AQ BV HM TF",
};
const regionByCountry = new Map(
    Object.entries(regions).flatMap(([region, countries]) =>
        countries
            .split(" ")
            .map((country): [string, string] => [country, region]),
    ),
);
const division = z.tuple([
    z.uuid(),
    z.string(),
    z.enum([
        "country",
        "dependency",
        "region",
        "county",
        "localadmin",
        "locality",
        "district_capital",
    ]),
    z.string().trim().min(1),
    z.record(z.string(), z.string()).nullable(),
    z.array(z.uuid()).min(1),
]);
type Source = z.infer<typeof division>;
type Area = Omit<typeof area.$inferInsert, "edition" | "localizedNames"> & {
    localizedNames: Record<string, string>;
};
const localTypes = new Map<string, Source[2]>([
    ["FR", "locality"],
    ["BR", "locality"],
    ["IT", "locality"],
    ["AT", "locality"],
    ["CH", "localadmin"],
    ["CZ", "localadmin"],
    ["SK", "localadmin"],
    ["JP", "county"],
    ["NL", "county"],
    ["CO", "county"],
    ["PT", "county"],
    ["KG", "locality"],
    ["CA", "locality"],
    ["DE", "locality"],
    ["US", "locality"],
]);
function surveyLevel([, country, subtype]: Source):
    | GeographicLevel
    | undefined {
    if (subtype === "country" || subtype === "dependency") return "country";
    if (subtype === "region") return "subdivision";
    if (
        subtype === localTypes.get(country) ||
        (country === "CZ" && subtype === "locality")
    )
        return "municipality";
    if (subtype === "county" || subtype === "district_capital")
        return "district";
    return undefined;
}

const provenance = z.strictObject({
    release: z.string(),
    files: z
        .array(z.strictObject({ url: z.url(), sha256: z.hash("sha256") }))
        .min(1),
    python: z.string(),
    pyarrow: z.string(),
});

async function loadDivisions() {
    const child = spawn(
        "uv",
        [
            "run",
            "--no-project",
            "--python",
            ">=3.12",
            "--with",
            "pyarrow==27.0.0",
            "python",
            "scripts/overture.py",
        ],
        {
            stdio: ["ignore", "pipe", "inherit"],
            env: {
                ...process.env,
                CONNECTION_STRING: undefined,
                CONNECTION_STRING_READ: undefined,
            },
        },
    );
    const finished = once(child, "close");
    const records = new Map<string, Source>();
    let source: z.infer<typeof provenance> | undefined;
    try {
        for await (const line of createInterface({ input: child.stdout })) {
            if (!source) {
                source = provenance.parse(JSON.parse(line));
                continue;
            }
            const row = division.parse(JSON.parse(line));
            const [id, , , , , path] = row;
            if (!surveyLevel(row)) continue;
            if (path.at(-1) !== id || records.has(id))
                throw new Error(`Invalid Overture hierarchy: ${id}`);
            records.set(id, row);
            if (row[2] === "district_capital") {
                const city = `city:${id}`;
                records.set(city, [
                    city,
                    row[1],
                    "locality",
                    row[3],
                    row[4],
                    [...path, city],
                ]);
            }
        }
        if ((await finished)[0] !== 0 || !source)
            throw new Error("Overture download or extraction failed");
        return { source, records };
    } finally {
        if (child.exitCode === null) child.kill();
    }
}

function directory(records: Map<string, Source>) {
    const languages = ZodSupportedDisplayLanguageCodes.options;
    const rows = new Map<string, Area>();
    const countries = new Map<string, string>();
    const contexts = new Map<string, string>();
    function add({
        row,
        names,
        parent,
        aliases = [],
    }: {
        row: GeographicArea;
        names: Source[4];
        parent?: Area;
        aliases?: string[];
    }) {
        function localName(language: string) {
            return (
                names?.[language] ??
                (language.startsWith("zh-") ? names?.zh : undefined) ??
                row.name
            );
        }
        function contextualize(language: string) {
            const label = localName(language);
            if (!parent) return label;
            const context = parent.localizedNames[language] ?? parent.name;
            return context.startsWith(`${label}, `) || context === label
                ? context
                : `${label}, ${context}`;
        }
        const name = contextualize("en");
        const localizedNames: Area["localizedNames"] = {};
        for (const language of languages) {
            const localized = contextualize(language);
            if (localized !== name && localized.length <= 189)
                localizedNames[language] = localized;
        }
        const exact = new Set(
            [row.name, ...aliases, ...Object.values(names ?? {})].map(
                geographicSearchText,
            ),
        );
        const context = parent ? (contexts.get(parent.code) ?? "") : "";
        if (row.level !== "municipality" && row.level !== "region") {
            const labels = new Set(
                [...aliases, ...languages.map(localName)].map(
                    geographicSearchText,
                ),
            );
            contexts.set(row.code, [...labels, context].join(" ").trim());
        }
        const place = {
            ...geographicArea.parse({ ...row, name }),
            localizedNames,
            search: `${geographicSearchText(name)}\n${[...exact].join("\n")}\n${context}`,
        };
        rows.set(row.code, place);
    }
    for (const code of Object.keys(regions)) {
        const names = Object.fromEntries(
            languages.map((language) => [
                language,
                new Intl.DisplayNames(language, { type: "region" }).of(
                    code === "010" ? "AQ" : code,
                ) ?? code,
            ]),
        );
        add({
            row: { code, name: names.en, level: "region", ancestors: [] },
            names,
        });
    }
    for (const [code, iso, subtype, native, names] of records.values()) {
        if (subtype !== "country" && subtype !== "dependency") continue;
        const region = regionByCountry.get(iso);
        if (!region || countries.has(iso))
            throw new Error(`Review world region for ${iso}`);
        countries.set(iso, code);
        add({
            row: {
                code,
                name: names?.en ?? native,
                level: "country",
                ancestors: [region],
            },
            aliases: [iso, native],
            names,
        });
    }
    for (const level of ["subdivision", "district", "municipality"] as const) {
        for (const record of records.values()) {
            if (surveyLevel(record) !== level) continue;
            const [code, iso, , native, names, path] = record;
            const root = countries.get(iso);
            if (!root || !path.includes(root))
                throw new Error(`Missing root for ${code}`);
            const parentId = path
                .slice(path.indexOf(root), -1)
                .findLast((id) => {
                    const ancestor = rows.get(id);
                    return ancestor && ancestor.level !== level;
                });
            const parent = parentId && rows.get(parentId);
            if (!parent) throw new Error(`Invalid parent for ${code}`);
            add({
                row: {
                    code,
                    level,
                    name: names?.en ?? native,
                    ancestors: [...parent.ancestors, parent.code],
                },
                aliases: [native],
                names,
                parent,
            });
        }
    }
    const result = [...rows.values()];
    for (const language of languages) {
        const labels = new Map<string, Area>();
        const duplicates = new Set<Area>();
        for (const row of result) {
            const name = row.localizedNames[language] ?? row.name;
            const key = `${row.level}:${name.toLowerCase()}`;
            const previous = labels.get(key);
            if (previous) {
                duplicates.add(previous);
                duplicates.add(row);
            } else labels.set(key, row);
        }
        for (const row of duplicates) {
            if (language === "en") row.name += ` (${row.code.slice(0, 8)})`;
            else
                row.localizedNames = Object.fromEntries(
                    Object.entries(row.localizedNames).filter(
                        ([code]) => code !== language,
                    ),
                );
        }
    }
    for (const row of result) geographicArea.shape.name.parse(row.name);
    if (countries.size < 248 || result.length < 50000)
        throw new Error("Incomplete Overture release");
    return result.sort((a, b) => (a.code < b.code ? -1 : 1));
}

const action = z
    .enum(["check", "import", "status", "package"])
    .parse(process.argv[2]);
const input = action === "status" ? undefined : await loadDivisions();
const rows = input ? directory(input.records) : [];
input?.records.clear();
const hash = createHash("sha256");
for (const row of rows) hash.update(JSON.stringify(row));
const edition = hash.digest("hex");
if (action !== "status") {
    process.stdout.write(`${edition} ${String(rows.length)} areas\n`);
    for (const level of [
        "country",
        "subdivision",
        "district",
        "municipality",
    ]) {
        const areas = rows.filter((row) => row.level === level);
        const countries = new Set(
            areas.map((row) => row.ancestors[1] ?? row.code),
        );
        process.stdout.write(
            `${level}: ${String(areas.length)} areas in ${String(countries.size)} countries or territories\n`,
        );
    }
}
if (action === "package" || action === "import") {
    if (edition !== process.env.GEOGRAPHY_EDITION)
        throw new Error("Run geography-check and confirm the edition");
}
if (action === "package" && input) {
    const git = (...args: string[]) =>
        execFileSync("git", args, { encoding: "utf8" }).trim();
    const dirty = git(
        "status",
        "--porcelain",
        "--",
        "scripts/geography.ts",
        "scripts/overture.py",
        "scripts/geography",
        "src/shared/languages.ts",
        "src/shared/surveyGeography.ts",
        "pnpm-lock.yaml",
    );
    const manifest = {
        ...input.source,
        edition,
        areaCount: rows.length,
        importerCommit: dirty ? null : git("rev-parse", "HEAD"),
        node: process.version,
        icu: process.versions.icu,
        languages: ZodSupportedDisplayLanguageCodes.options,
        regions,
        localTypes: Object.fromEntries(localTypes),
        attribution: await readFile("scripts/geography/ATTRIBUTION.md", "utf8"),
    };
    const base = join(
        process.env.GEOGRAPHY_CACHE_DIR ?? "../../.local/geography",
        `geography-${edition}`,
    );
    function* lines() {
        yield `${JSON.stringify(manifest)}\n`;
        for (const row of rows) yield `${JSON.stringify(row)}\n`;
    }
    await pipeline(
        lines(),
        createGzip(),
        createWriteStream(`${base}.ndjson.gz`),
    );
    await writeFile(`${base}.json`, `${JSON.stringify(manifest, null, 2)}\n`);
    if (dirty)
        process.stderr.write(
            "Preview only: commit importer changes before publishing.\n",
        );
    process.stdout.write(`${base}.ndjson.gz\n${base}.json\n`);
}
if (action === "import" || action === "status") {
    const connection = postgres(
        z.string().min(1).parse(process.env.CONNECTION_STRING),
        { max: 1 },
    );
    const db = drizzle({ client: connection });
    try {
        if (action === "import") {
            await db.transaction(async (tx) => {
                const inserted = await tx
                    .insert(dataset)
                    .values({ edition, areaCount: rows.length })
                    .onConflictDoNothing()
                    .returning({ edition: dataset.edition });
                if (!inserted.length) return;
                const batchSize = 2000;
                for (
                    let offset = 0;
                    offset < rows.length;
                    offset += batchSize
                ) {
                    await tx
                        .insert(area)
                        .values(
                            rows
                                .slice(offset, offset + batchSize)
                                .map((row) => ({ ...row, edition })),
                        );
                }
            });
        }
        const releases = await db
            .select()
            .from(dataset)
            .orderBy(desc(dataset.publishedAt));
        process.stdout.write(`${JSON.stringify(releases)}\n`);
    } finally {
        await connection.end();
    }
}
