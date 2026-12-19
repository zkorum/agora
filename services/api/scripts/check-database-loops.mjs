import { globSync, readFileSync } from "node:fs";
import ts from "typescript";

// Follow the outer query chain only: a SELECT inside an UPDATE predicate
// doesn't incur a separate round trip.
function isRead(expression) {
    if (ts.isParenthesizedExpression(expression))
        return isRead(expression.expression);
    while (
        ts.isCallExpression(expression) &&
        ts.isPropertyAccessExpression(expression.expression)
    ) {
        const { name, expression: receiver } = expression.expression;
        const method = name.text;
        if (method === "for") return false;
        if (
            (method === "all" || method === "allSettled") &&
            ts.isIdentifier(receiver) &&
            receiver.text === "Promise"
        ) {
            const [tasks] = expression.arguments;
            return (
                tasks &&
                ts.isArrayLiteralExpression(tasks) &&
                tasks.elements.some(isRead)
            );
        }
        // insert(table).select(query) is one write, not an independent read.
        if (
            method === "select" &&
            ts.isCallExpression(receiver) &&
            ts.isPropertyAccessExpression(receiver.expression) &&
            receiver.expression.name.text === "insert"
        )
            return false;
        if (
            [
                "select",
                "selectDistinct",
                "selectDistinctOn",
                "$count",
                "findMany",
                "findFirst",
            ].includes(method)
        )
            return true;
        expression = receiver;
    }
    return false;
}

function fixedList(node) {
    return (
        ts.isArrayLiteralExpression(node) &&
        !node.elements.some(ts.isSpreadElement)
    );
}

// A local tuple of tables or method descriptors has a fixed query count.
function declaresTuple(statement, name) {
    if (!ts.isVariableStatement(statement)) return false;
    const list = statement.declarationList;
    return (
        Boolean(list.flags & ts.NodeFlags.Const) &&
        list.declarations.some(
            ({ name: binding, initializer }) =>
                ts.isIdentifier(binding) &&
                binding.text === name &&
                initializer &&
                ts.isAsExpression(initializer) &&
                ts.isTypeReferenceNode(initializer.type) &&
                ts.isIdentifier(initializer.type.typeName) &&
                initializer.type.typeName.text === "const" &&
                fixedList(initializer.expression),
        )
    );
}

export function repeatedReads(source) {
    const lines = [];
    function report(node) {
        lines.push(
            source.getLineAndCharacterOfPosition(node.getStart(source)).line +
                1,
        );
    }
    function visit(node, inLoop, parent) {
        if (ts.isFunctionLike(node)) {
            // Collection callbacks run per item; unrelated closures may run later.
            inLoop =
                ts.isCallExpression(parent) &&
                parent.arguments[0] === node &&
                ts.isPropertyAccessExpression(parent.expression) &&
                ["map", "flatMap", "forEach"].includes(
                    parent.expression.name.text,
                ) &&
                (inLoop || !fixedList(parent.expression.expression));
            if (inLoop && ts.isArrowFunction(node) && isRead(node.body))
                report(node.body);
        }
        if (ts.isForStatement(node)) {
            if (node.initializer) visit(node.initializer, inLoop, node);
            const step = node.incrementor;
            // Open-ended retries and pagination don't walk an indexed collection.
            const perItem =
                node.condition &&
                step &&
                (ts.isPostfixUnaryExpression(step) ||
                    ts.isPrefixUnaryExpression(step) ||
                    (ts.isBinaryExpression(step) &&
                        step.operatorToken.kind ===
                            ts.SyntaxKind.PlusEqualsToken &&
                        ts.isNumericLiteral(step.right) &&
                        step.right.text === "1"));
            visit(node.statement, inLoop || perItem, node);
            return;
        }
        if (ts.isForOfStatement(node)) {
            visit(node.expression, inLoop, node);
            const iterable = node.expression;
            // Fixed table lists and explicit chunks aren't per-record reads.
            const batched =
                fixedList(iterable) ||
                (ts.isIdentifier(iterable) &&
                    ts.isBlock(parent) &&
                    parent.statements.some((statement) =>
                        declaresTuple(statement, iterable.text),
                    )) ||
                (ts.isCallExpression(iterable) &&
                    ts.isIdentifier(iterable.expression) &&
                    iterable.expression.text === "chunks");
            visit(node.statement, inLoop || !batched, node);
            return;
        }
        if (inLoop && ts.isAwaitExpression(node) && isRead(node.expression))
            report(node);
        ts.forEachChild(node, (child) => visit(child, inLoop, node));
    }
    visit(source, false);
    return lines;
}

if (import.meta.main) {
    const files = globSync("services/*/src/**/*.{ts,js}").filter(
        (file) =>
            !/^services\/(agora|app)\//.test(file) &&
            !/\/src\/(shared|shared-backend|shared-app-api|generated)\//.test(
                file,
            ) &&
            !/\.(test|d)\.ts$/.test(file),
    );
    if (!files.length) throw new Error("No TypeScript service source found");
    for (const file of files.sort()) {
        const source = ts.createSourceFile(
            file,
            readFileSync(file, "utf8"),
            ts.ScriptTarget.Latest,
        );
        for (const line of repeatedReads(source))
            console.warn(
                `${file}:${line}  Warning: check for a database read per item.`,
            );
    }
    console.log(
        `Checked ${files.length} JS/TS service files for repeated reads.`,
    );
}
