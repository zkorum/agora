import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { z } from "zod";
import {
    DYNAMIC_SQL_EXPRESSION,
    inspectSql,
    type SqlOperation,
} from "./soft-delete-sql.js";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const ignoredDirectories = new Set([
    "node_modules",
    ".venv",
    "dist",
    ".svelte-kit",
    ".quasar",
    ".email-build",
    "__pycache__",
]);
const sourceExtension = /\.(ts|tsx|js|mjs|cjs|py|sql|vue|svelte)$/;
const developmentExercise =
    "services/conversation-email-update-worker/src/devExercise/";

export interface PolicySource {
    readonly path: string;
    readonly source: string;
}

type Operation =
    | SqlOperation
    | "Drizzle delete"
    | "SQLAlchemy delete"
    | "Python .delete"
    | "Historical migration modified"
    | "Approved retirement migration modified";
export interface SourceFinding {
    readonly line: number;
    readonly operation: Operation;
}
export interface PolicyFinding extends SourceFinding {
    readonly path: string;
}

export function isProductionSource(path: string): boolean {
    const normalized = path.replaceAll("\\", "/");
    return (
        !normalized.split("/").some((part) => ignoredDirectories.has(part)) &&
        // Local Vite caches, app builds and browser reports contain bundled JS.
        !/^services\/app\/(?:\.local|\.netlify|build|storybook-static|playwright-report|test-results)(?:\/|$)/.test(
            normalized,
        ) &&
        !/\.(test|spec)\./.test(normalized) &&
        !/^services\/[^/]+\/(?:tests|test)(?:\/|$)/.test(normalized) &&
        !/(^|\/)test_[^/]+\.py$/.test(normalized) &&
        !normalized.startsWith(developmentExercise) &&
        normalized !== developmentExercise.slice(0, -1) &&
        !normalized.startsWith("services/api/drizzle/") &&
        normalized !== "services/api/drizzle" &&
        !normalized.startsWith("services/deletion-worker/") &&
        normalized !== "services/deletion-worker"
    );
}

export function getHistoricalMigrationFinding({
    source,
    hashes,
}: {
    source: PolicySource;
    hashes: ReadonlyMap<string, string>;
}): SourceFinding | undefined {
    const expected = hashes.get(source.path);
    if (expected === undefined) return undefined;
    return expected === createHash("sha256").update(source.source).digest("hex")
        ? undefined
        : { line: 1, operation: "Historical migration modified" };
}

export async function loadHistoricalMigrationHashes(): Promise<
    ReadonlyMap<string, string>
> {
    const source = await readFile(
        new URL("./historical-destructive-migrations.json", import.meta.url),
        "utf8",
    );
    const schema = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/));
    return new Map(Object.entries(schema.parse(JSON.parse(source))));
}

// Pin each approved retirement in full rather than exempting a table or operation.
const approvedRetirementHashes = new Map([
    [
        "services/api/database/flyway/V0119__retire_zupass.sql",
        "178bd7ad290f429453a68683ae488f58fa4a5cded6fce9760a1f5b364745b8b8",
    ],
    [
        "services/api/database/flyway/V0121__20261208232956_retire_user_mute_preference.sql",
        "3945853ec4deaa87ff6346e69cfed9337c1aebb2fa065a3b24e55749c970e0b8",
    ],
    [
        "services/api/database/flyway/V0123.2__remove_survey_free_text_data.sql",
        "346b11788e537a68e443cb9a9cc7d2e36dc5e3956880f46e4c903130e945f9da",
    ],
    [
        "services/api/database/flyway/V0124__20261209173739_lumpy_pretty_boy.sql",
        "26ab3b76b239f01b88519ad9fa6fc3fdafc858a418cc81138d76596580b481cd",
    ],
    [
        "services/api/database/flyway/V0140__retire_project_surveys_and_gathering_seeds.sql",
        "f56623e6f5fa4a4feca3aa308fa0290fbb612ae4f25c3f8fcd8ec12d4864495a",
    ],
    [
        "services/api/database/flyway/V0146.1__retire_live_plural_rankings.sql",
        "6aee1620386b9feec050bd384d0124800ca920322f910b3b35bc399fd56d69f0",
    ],
    [
        "services/api/database/flyway/V0147.1__retire_comparison_snapshots.sql",
        "3d8488506065c6c4675074facb3f25eba8930685d4d12f96397e438fb236e666",
    ],
    [
        "services/api/database/flyway/V0147.2__retire_mapping_snapshots.sql",
        "ec8709359833472dfead68c63ae0a41a4ba69b25bca104ac36ed2b9c0f12771e",
    ],
    [
        "services/api/database/flyway/V0147.3__retire_qv_snapshots.sql",
        "9e7b6ae657fcff8cb93a36647716bb72a6bd48dbb0f314db7370627e253852d2",
    ],
]);

export function getApprovedRetirementFinding(
    source: PolicySource,
): SourceFinding | undefined {
    return createHash("sha256").update(source.source).digest("hex") ===
        approvedRetirementHashes.get(source.path)
        ? undefined
        : { line: 1, operation: "Approved retirement migration modified" };
}

function hasDeleteResult(type: ts.Type): boolean {
    if (type.isUnionOrIntersection()) return type.types.some(hasDeleteResult);
    const symbol = type.getSymbol();
    return (
        symbol !== undefined &&
        /^(?:Pg|MySql|SQLite)(?:Async|Sync|Effect)?Delete/.test(symbol.name) &&
        symbol.declarations?.some((declaration) =>
            declaration
                .getSourceFile()
                .fileName.replaceAll("\\", "/")
                .includes("/drizzle-orm/"),
        ) === true
    );
}

function getStringExpression({
    node,
    checker,
    seen,
}: {
    node: ts.Node;
    checker: ts.TypeChecker;
    seen: ReadonlySet<ts.Node>;
}): string | undefined {
    if (seen.has(node)) return undefined;
    const nextSeen = new Set([...seen, node]);
    const value = (child: ts.Node): string | undefined =>
        getStringExpression({ node: child, checker, seen: nextSeen });
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        return node.text;
    if (ts.isParenthesizedExpression(node)) return value(node.expression);
    if (ts.isTemplateExpression(node))
        return (
            node.head.text +
            node.templateSpans
                .map(
                    (span) =>
                        (value(span.expression) ?? DYNAMIC_SQL_EXPRESSION) +
                        span.literal.text,
                )
                .join("")
        );
    if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
        const left = value(node.left);
        const right = value(node.right);
        return left === undefined && right === undefined
            ? undefined
            : (left ?? DYNAMIC_SQL_EXPRESSION) +
                  (right ?? DYNAMIC_SQL_EXPRESSION);
    }
    if (ts.isIdentifier(node)) {
        const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
        if (
            declaration !== undefined &&
            ts.isVariableDeclaration(declaration) &&
            ts.isVariableDeclarationList(declaration.parent) &&
            (declaration.parent.flags & ts.NodeFlags.Const) !== 0 &&
            declaration.initializer !== undefined
        ) {
            return value(declaration.initializer);
        }
    }
    return undefined;
}

function isCompoundString(node: ts.Node): boolean {
    return (
        ts.isTemplateExpression(node) ||
        ts.isParenthesizedExpression(node) ||
        (ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    );
}

export function inspectTypeScript({
    sourceFile,
    checker,
}: {
    sourceFile: ts.SourceFile;
    checker: ts.TypeChecker;
}): SourceFinding[] {
    const findings: SourceFinding[] = [];
    const factories = new Map<ts.Type, boolean>();
    const visit = (node: ts.Node): void => {
        const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        if (ts.isCallExpression(node)) {
            const callable = checker.getTypeAtLocation(node.expression);
            let deletes = factories.get(callable);
            if (deletes === undefined) {
                deletes = callable
                    .getCallSignatures()
                    .some((signature) =>
                        hasDeleteResult(
                            checker.getReturnTypeOfSignature(signature),
                        ),
                    );
                factories.set(callable, deletes);
            }
            if (deletes) findings.push({ line, operation: "Drizzle delete" });
        }
        // Inspect whole expressions, so split SQL literals cannot evade the check.
        const carrier =
            ts.isStringLiteral(node) ||
            ts.isNoSubstitutionTemplateLiteral(node) ||
            isCompoundString(node);
        if (
            carrier &&
            !isCompoundString(node.parent) &&
            !ts.isLiteralTypeNode(node.parent)
        ) {
            // A literal compared to a statement (e.g. to reject it during
            // migration packaging) only produces a boolean. Still inspect
            // calls and constructed SQL on either side of the comparison.
            if (
                ts.isStringLiteral(node) &&
                ts.isBinaryExpression(node.parent) &&
                (node.parent.operatorToken.kind ===
                    ts.SyntaxKind.EqualsEqualsEqualsToken ||
                    node.parent.operatorToken.kind ===
                        ts.SyntaxKind.ExclamationEqualsEqualsToken)
            )
                return;
            const literal = getStringExpression({
                node,
                checker,
                seen: new Set(),
            });
            if (literal !== undefined)
                findings.push(
                    ...inspectSql(literal).map((finding) => ({
                        ...finding,
                        line,
                    })),
                );
        }
        ts.forEachChild(node, visit);
    };
    ts.forEachChild(sourceFile, visit);
    return findings;
}

const pythonResultSchema = z.array(
    z.object({
        path: z.string(),
        deletes: z.array(
            z.object({
                line: z.number().int().positive(),
                operation: z.enum(["SQLAlchemy delete", "Python .delete"]),
            }),
        ),
        literals: z.array(
            z.object({ line: z.number().int().positive(), source: z.string() }),
        ),
    }),
);

export function inspectPython(
    sources: readonly PolicySource[],
): PolicyFinding[] {
    let executable = process.env.SOFT_DELETE_PYTHON;
    if (executable === undefined) {
        const discovery = spawnSync("uv", ["python", "find", "3.13"], {
            encoding: "utf8",
            timeout: 30_000,
        });
        if (discovery.status !== 0)
            throw new Error(`Python discovery failed: ${discovery.stderr}`);
        executable = z.string().trim().min(1).parse(discovery.stdout);
    }
    const result = spawnSync(
        executable,
        ["-I", resolve(repositoryRoot, "scripts/check-soft-deletes.py")],
        {
            input: JSON.stringify(sources),
            encoding: "utf8",
            maxBuffer: 32 * 1024 * 1024,
            timeout: 30_000,
        },
    );
    if (result.status !== 0)
        throw new Error(`Python policy parser failed: ${result.stderr}`);
    const parsed = pythonResultSchema
        .length(sources.length)
        .parse(JSON.parse(result.stdout));
    const expected = new Set(sources.map((source) => source.path));
    return parsed.flatMap(({ path, deletes, literals }): PolicyFinding[] => {
        if (!expected.delete(path))
            throw new Error(
                `Unexpected or duplicate Python policy result: ${path}`,
            );
        return [
            ...deletes,
            ...literals.flatMap((literal) =>
                inspectSql(literal.source).map((finding) => ({
                    ...finding,
                    line: literal.line,
                })),
            ),
        ].map((finding) => ({ ...finding, path }));
    });
}

function embeddedScript(source: string): string {
    let cursor = 0;
    let result = "";
    const mask = (text: string): string => text.replace(/[^\r\n]/g, " ");
    const groupsSchema = z.object({ header: z.string(), body: z.string() });
    for (const match of source.matchAll(
        /(?<header><script\b(?:"[^"]*"|'[^']*'|[^'">])*>)((?<body>[\s\S]*?))<\/script\s*>/giu,
    )) {
        const { header, body } = groupsSchema.parse(match.groups);
        const start = match.index + header.length;
        result += mask(source.slice(cursor, start)) + body;
        cursor = start + body.length;
    }
    return result + mask(source.slice(cursor));
}

async function collectSources(directory: string): Promise<string[]> {
    const paths: string[] = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = resolve(directory, entry.name);
        if (!isProductionSource(relative(repositoryRoot, path))) continue;
        if (entry.isDirectory()) paths.push(...(await collectSources(path)));
        else if (
            sourceExtension.test(entry.name) &&
            !entry.name.endsWith(".d.ts")
        ) {
            if (entry.isSymbolicLink())
                throw new Error(
                    `Cannot verify a linked production source: ${path}`,
                );
            paths.push(path);
        }
    }
    return paths;
}

function compilerOptions(): ts.CompilerOptions {
    const config = ts.readConfigFile(
        resolve(repositoryRoot, "services/api/tsconfig.json"),
        (path) => ts.sys.readFile(path),
    );
    if (config.error !== undefined)
        throw new Error(
            ts.flattenDiagnosticMessageText(config.error.messageText, "\n"),
        );
    const json: unknown = config.config;
    const parsed = ts.parseJsonConfigFileContent(
        z.record(z.string(), z.unknown()).parse(json),
        ts.sys,
        resolve(repositoryRoot, "services/api"),
    );
    if (parsed.errors.length > 0)
        throw new Error(
            parsed.errors
                .map((error) =>
                    ts.flattenDiagnosticMessageText(error.messageText, "\n"),
                )
                .join("\n"),
        );
    return {
        ...parsed.options,
        allowJs: true,
        noEmit: true,
        paths: {
            ...parsed.options.paths,
            "*": [resolve(repositoryRoot, "services/api/node_modules/*")],
        },
    };
}

function inspectScripts({
    sources,
    options,
}: {
    sources: PolicySource[];
    options: ts.CompilerOptions;
}): PolicyFinding[] {
    const scripts = new Map(
        sources.map(({ path, source }) => {
            const component = /\.(vue|svelte)$/.test(path);
            return [
                component ? `${path}.ts` : path,
                { path, script: component ? embeddedScript(source) : source },
            ];
        }),
    );
    const host = ts.createCompilerHost(options);
    const getSourceFile = host.getSourceFile.bind(host);
    host.getSourceFile = (path, version, onError, fresh) => {
        const source = scripts.get(path);
        return source === undefined
            ? getSourceFile(path, version, onError, fresh)
            : ts.createSourceFile(path, source.script, version, true);
    };
    const program = ts.createProgram({
        rootNames: [...scripts.keys()],
        options,
        host,
    });
    const checker = program.getTypeChecker();
    const findings: PolicyFinding[] = [];
    for (const [virtualPath, script] of scripts) {
        const sourceFile = program.getSourceFile(virtualPath);
        if (sourceFile === undefined)
            throw new Error(`Policy check could not parse ${script.path}`);
        const errors = program.getSyntacticDiagnostics(sourceFile);
        if (errors.length > 0)
            throw new Error(
                `Cannot analyze ${script.path}: ${errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")).join("\n")}`,
            );
        findings.push(
            ...inspectTypeScript({ sourceFile, checker }).map((finding) => ({
                ...finding,
                path: script.path,
            })),
        );
    }
    return findings;
}

export async function checkRepository(): Promise<PolicyFinding[]> {
    const paths = [
        ...(await collectSources(resolve(repositoryRoot, "services"))),
        ...(await collectSources(resolve(repositoryRoot, "scripts"))),
    ];
    const sources = await Promise.all(
        paths.map(
            async (path): Promise<PolicySource> => ({
                path,
                source: await readFile(path, "utf8"),
            }),
        ),
    );
    // TypeScript retains inferred types for the lifetime of a program. Analyze
    // each service with its imports rather than keeping all client SDKs alive.
    const services = new Map<string, PolicySource[]>();
    for (const source of sources) {
        if (/\.(py|sql)$/.test(source.path)) continue;
        const [root, service] = relative(repositoryRoot, source.path).split(
            sep,
        );
        const key = root === "services" ? service : root;
        const group = services.get(key);
        if (group) group.push(source);
        else services.set(key, [source]);
    }
    const options = compilerOptions();
    const findings = [...services.values()].flatMap((sources) =>
        inspectScripts({ sources, options }),
    );
    findings.push(
        ...inspectPython(
            sources.filter((source) => source.path.endsWith(".py")),
        ),
    );
    const hashes = await loadHistoricalMigrationHashes();
    for (const source of sources.filter((entry) =>
        entry.path.endsWith(".sql"),
    )) {
        const normalized = {
            ...source,
            path: relative(repositoryRoot, source.path).replaceAll("\\", "/"),
        };
        if (approvedRetirementHashes.has(normalized.path)) {
            const changed = getApprovedRetirementFinding(normalized);
            if (changed !== undefined)
                findings.push({ ...changed, path: source.path });
        } else if (hashes.has(normalized.path)) {
            const changed = getHistoricalMigrationFinding({
                source: normalized,
                hashes,
            });
            if (changed !== undefined)
                findings.push({ ...changed, path: source.path });
        } else
            findings.push(
                ...inspectSql(source.source).map((finding) => ({
                    ...finding,
                    path: source.path,
                })),
            );
    }
    return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const findings = await checkRepository();
    for (const finding of findings)
        console.error(
            `${relative(repositoryRoot, finding.path)}:${String(finding.line)}: ${finding.operation}`,
        );
    if (findings.length > 0) process.exitCode = 1;
    else
        console.info(
            "Soft-delete policy passed: migration exceptions are hash-pinned; application hard deletes are confined to the deletion worker.",
        );
}
