import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { ESLint } from "eslint";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const { options, fileNames } = ts.getParsedCommandLineOfConfigFile(
    resolve(root, "tsconfig.json"),
    {},
    {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic(error) {
            throw new Error(
                ts.flattenDiagnosticMessageText(error.messageText, "\n"),
            );
        },
    },
);

const graph = new Map();
const generated = /^src\/(generated|shared|shared-backend|shared-app-api)\//;
for (const path of fileNames) {
    const file = relative(root, path);
    if (
        file.startsWith("src/") &&
        !generated.test(file) &&
        !file.endsWith(".test.ts") &&
        !file.endsWith(".d.ts")
    )
        graph.set(file, new Map());
}
if (!graph.size) throw new Error("No API source files found");

for (const [file, edges] of graph) {
    const path = resolve(root, file);
    const source = ts.createSourceFile(
        path,
        readFileSync(path, "utf8"),
        ts.ScriptTarget.Latest,
    );
    for (const statement of source.statements) {
        if (
            !ts.isImportDeclaration(statement) &&
            !ts.isExportDeclaration(statement)
        )
            continue;
        const specifier = statement.moduleSpecifier;
        if (!specifier || !/^(?:@\/|\.)/.test(specifier.text)) continue;
        const { resolvedModule } = ts.resolveModuleName(
            specifier.text,
            path,
            options,
            ts.sys,
        );
        if (!resolvedModule) continue;
        const target = relative(root, resolvedModule.resolvedFileName);
        if (!graph.has(target)) continue;
        const line =
            source.getLineAndCharacterOfPosition(specifier.getStart(source))
                .line + 1;
        if (
            file.startsWith("src/service/") &&
            target.startsWith("src/controller/")
        ) {
            console.error(
                `${file}:${line}  Services must not depend on ${target}`,
            );
            process.exitCode = 1;
        }
        // With verbatimModuleSyntax, `import { type T }` still emits
        // `import {} from ...`, which evaluates the module for side effects.
        const typeOnly = ts.isImportDeclaration(statement)
            ? statement.importClause?.isTypeOnly
            : statement.isTypeOnly;
        if (!typeOnly) edges.set(target, line);
    }
}

// Show a short path back to each affected module, including indirect cycles.
function shortestCycle(start) {
    const queue = [start];
    const previous = new Map([[start, undefined]]);
    for (const file of queue) {
        for (const target of graph.get(file).keys()) {
            if (target === start) {
                const cycle = [start];
                for (let step = file; step; step = previous.get(step))
                    cycle.unshift(step);
                return cycle;
            }
            if (previous.has(target)) continue;
            previous.set(target, file);
            queue.push(target);
        }
    }
}

const cycles = Array.from(graph.keys(), shortestCycle).filter(Boolean);
const shown = new Set();
const verbose = process.argv.includes("--all");
let hidden = 0;
cycles.sort((a, b) => a.length - b.length);
for (const cycle of cycles) {
    if (cycle.every((file) => shown.has(file))) continue;
    for (const member of cycle) shown.add(member);
    if (!verbose && cycle.length > 3) {
        hidden++;
        continue;
    }
    const [file, ...rest] = cycle;
    const line = graph.get(file).get(rest[0]);
    console.warn(`${file}:${line}  Review import cycle: ${rest.join(" -> ")}`);
}
console.log(
    `API: ${cycles.length} of ${graph.size} modules in static import cycles.`,
);
if (hidden)
    console.log(`Show ${hidden} longer paths: pnpm check:architecture --all`);

const lint = new ESLint({
    cwd: root,
    ruleFilter: ({ ruleId }) =>
        ruleId.startsWith("agora-db/") || ruleId === "no-restricted-syntax",
});
const results = await lint.lintFiles(["src/controller", "src/index.ts"]);
const formatter = await lint.loadFormatter("stylish");
const report = await formatter.format(results);
if (report) console.log(report);
if (results.some((result) => result.errorCount)) process.exitCode = 1;
