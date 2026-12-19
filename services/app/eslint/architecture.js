import { ESLint } from "eslint";
import tseslint from "typescript-eslint";

const exits = new Set(["BreakStatement", "ReturnStatement", "ThrowStatement"]);

/**
 * Match the slice bounds to the loop stride. A slice alone can still
 * repeat the same work on every iteration.
 * @param {import("estree").ForStatement} loop
 * @param {import("estree").Node | null | undefined} slice
 */
function isStrideSlice(loop, slice) {
  const step = loop.update;
  if (
    step?.type !== "AssignmentExpression" ||
    step.operator !== "+=" ||
    step.left.type !== "Identifier" ||
    step.right.type !== "Literal" ||
    typeof step.right.value !== "number" ||
    step.right.value <= 1 ||
    slice?.type !== "CallExpression" ||
    slice.callee.type !== "MemberExpression" ||
    slice.callee.property.type !== "Identifier" ||
    slice.callee.property.name !== "slice"
  )
    return false;
  const start = slice.arguments.at(0);
  const end = slice.arguments.at(1);
  return (
    start?.type === "Identifier" &&
    start.name === step.left.name &&
    end?.type === "BinaryExpression" &&
    end.operator === "+" &&
    end.left.type === "Identifier" &&
    end.left.name === step.left.name &&
    end.right.type === "Literal" &&
    end.right.value === step.right.value
  );
}

/**
 * @param {import("estree").ForStatement} loop
 * @param {import("estree").CallExpression} call
 */
function sendsSlice(loop, call) {
  if (loop.body.type !== "BlockStatement") return false;
  const options = call.arguments.at(0);
  if (options?.type !== "ObjectExpression") return false;
  const body = options.properties.find(
    (p) =>
      p.type === "Property" &&
      p.key.type === "Identifier" &&
      p.key.name === "body",
  );
  if (body?.type !== "Property" || body.value.type !== "ObjectExpression")
    return false;
  for (const statement of loop.body.body) {
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const")
      continue;
    for (const { id, init } of statement.declarations) {
      if (
        id.type === "Identifier" &&
        isStrideSlice(loop, init) &&
        body.value.properties.some(
          (p) =>
            p.type === "Property" &&
            p.value.type === "Identifier" &&
            p.value.name === id.name,
        )
      )
        return true;
    }
  }
  return false;
}

/**
 * @param {import("estree").ForStatement} loop
 * @param {import("estree").CallExpression} call
 */
function awaitsBatch(loop, call) {
  const { callee } = call;
  if (
    callee.type !== "MemberExpression" ||
    callee.object.type !== "Identifier" ||
    callee.object.name !== "Promise" ||
    callee.property.type !== "Identifier" ||
    !["all", "allSettled"].includes(callee.property.name)
  )
    return false;
  const tasks = call.arguments.at(0);
  if (
    tasks?.type !== "CallExpression" ||
    tasks.callee.type !== "MemberExpression" ||
    tasks.callee.property.type !== "Identifier" ||
    tasks.callee.property.name !== "map"
  )
    return false;
  return isStrideSlice(loop, tasks.callee.object);
}

// Look for a request per item, excluding cursor pagination, open-ended
// retries and loops that only select one item before exiting.
/** @type {import("eslint").Rule.RuleModule} */
const serialCalls = {
  meta: {
    schema: [],
    messages: {
      serial: "Check how many sequential calls this collection can trigger.",
    },
  },
  create(context) {
    return {
      AwaitExpression(node) {
        if (node.argument.type !== "CallExpression") return;
        const ancestors = context.sourceCode.getAncestors(node);
        for (const parent of ancestors.toReversed()) {
          switch (parent.type) {
            case "BlockStatement":
              if (parent.body.some((statement) => exits.has(statement.type)))
                return;
              break;
            case "ForStatement":
            case "ForOfStatement":
              if (!ancestors.includes(parent.body)) return;
              if (parent.type === "ForStatement" ? !parent.test : parent.await)
                return;
              if (
                parent.type === "ForStatement" &&
                (sendsSlice(parent, node.argument) ||
                  awaitsBatch(parent, node.argument))
              )
                return;
              context.report({ node, messageId: "serial" });
              return;
            case "WhileStatement":
            case "DoWhileStatement":
            case "ReturnStatement":
            case "ArrowFunctionExpression":
            case "FunctionExpression":
            case "FunctionDeclaration":
              return;
          }
        }
      },
    };
  },
};

// Keep review prompts out of normal lint, which treats warnings as errors.
/** @type {import("eslint").Linter.Config[]} */
const review = [
  tseslint.configs.disableTypeChecked,
  {
    files: ["src/lib/{api,server}/**/*.ts"],
    ignores: ["**/*.test.ts"],
    plugins: { review: { rules: { "serial-calls": serialCalls } } },
    rules: { "review/serial-calls": "warn" },
  },
  {
    files: ["src/lib/api/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "warn",
        {
          selector:
            "ObjectExpression:has(Property[key.name=queryFn] :matches(Property[key.name=kind][value.value=unavailable], ReturnStatement[argument.name=unavailable]))" +
            " > Property[key.name=refetchInterval] > ArrowFunctionExpression:has(MemberExpression[property.name=status]):not(:has(MemberExpression[property.name=data]))",
          message:
            "This query handles unavailable results. Check whether polling should continue for them.",
        },
        {
          selector:
            "AwaitExpression > NewExpression[callee.name=Promise] > ArrowFunctionExpression > CallExpression[callee.name=setTimeout]",
          message: "Check whether cancellation also stops this delay.",
        },
      ],
    },
  },
  {
    files: ["src/lib/server/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "warn",
        {
          selector:
            "AwaitExpression > CallExpression[callee.object.name=Promise][callee.property.name=all]" +
            ":has(ArrayExpression > ConditionalExpression CallExpression[callee.name=readParticipantPage]" +
            ":not(:has(ObjectExpression > Property[key.name=purpose][value.value=metadata])))",
          message:
            "Check whether an optional read can delay the first HTML response.",
        },
      ],
    },
  },
];

export const architecture = new ESLint({
  overrideConfig: review,
  ruleFilter: ({ ruleId }) =>
    ruleId.startsWith("app-policy/") ||
    ruleId === "review/serial-calls" ||
    ruleId === "no-restricted-syntax",
});

if (import.meta.main) {
  const results = await architecture.lintFiles(["src"]);
  const formatter = await architecture.loadFormatter("stylish");
  console.log(await formatter.format(results));
  if (results.some((result) => result.errorCount)) process.exitCode = 1;
}
