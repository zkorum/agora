import { dirname, resolve } from "node:path";

import {
  findVariable,
  getPropertyName,
  getStaticValue,
} from "@eslint-community/eslint-utils";

const retryModule = resolve(
  import.meta.dirname,
  "../src/lib/api/safe-read-retry",
);

/** @typedef {import("estree").Node} Node */
/** @typedef {{key?: true, query?: import("estree").Property, retry?: "shared" | "disabled" | "custom" | "unknown", delay?: "shared" | "custom" | "unknown"}} Options */

/** @param {Node | {type: "TSAsExpression", expression: Node} | {type: "TSSatisfiesExpression", expression: Node}} node */
function unwrap(node) {
  return node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression"
    ? node.expression
    : node;
}

/** @type {import("eslint").Rule.RuleModule} */
const queryOptions = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      retry:
        "Spread ...safeReadRetry from #lib/api/safe-read-retry.js into query options. Use retry: false when the underlying read already handles retries.",
      signal:
        "Accept the query's AbortSignal and pass it to the read so cancellation reaches the SDK.",
    },
  },
  create(context) {
    /** @param {Node} node */
    function binding(node) {
      if (node.type !== "Identifier") return;
      return findVariable(context.sourceCode.getScope(node), node)?.defs.at(0);
    }

    /** @param {Node} expression @returns {Node} */
    function sourceOf(expression) {
      let node = unwrap(expression);
      const seen = new Set();
      while (node.type === "Identifier" && !seen.has(node)) {
        seen.add(node);
        const definition = binding(node);
        if (
          definition?.type !== "Variable" ||
          definition.parent.kind !== "const" ||
          definition.node.id.type !== "Identifier" ||
          !definition.node.init
        )
          break;
        node = unwrap(definition.node.init);
      }
      return node;
    }

    /** @param {Node} node */
    function namedImport(node) {
      if (node.type === "MemberExpression") {
        const owner = binding(node.object);
        if (
          owner?.type === "ImportBinding" &&
          owner.node.type === "ImportNamespaceSpecifier"
        )
          return {
            name: getPropertyName(node, context.sourceCode.getScope(node)),
            source: owner.parent.source.value,
          };
        return;
      }
      const definition = binding(node);
      if (
        definition?.type === "ImportBinding" &&
        definition.node.type === "ImportSpecifier" &&
        definition.node.imported.type === "Identifier"
      ) {
        return {
          name: definition.node.imported.name,
          source: definition.parent.source.value,
        };
      }
    }

    /** @param {Node} node */
    function isQueryFactory(node) {
      if (node.type !== "CallExpression") return false;
      const imported = namedImport(node.callee);
      return (
        imported?.source === "@tanstack/svelte-query" &&
        (imported.name === "queryOptions" ||
          imported.name === "infiniteQueryOptions")
      );
    }

    /** @type {WeakMap<Node, Options>} */
    const policies = new WeakMap();

    /** @param {Node} node @returns {Options} */
    function optionsOf(node) {
      const known = policies.get(node);
      if (known) return known;
      policies.set(node, {}); // Break cycles between local const initializers.
      const result = readOptions(node);
      policies.set(node, result);
      return result;
    }

    /** @param {Node} node @returns {Options} */
    function readOptions(node) {
      node = sourceOf(node);
      const imported = namedImport(node);
      if (
        imported?.name === "safeReadRetry" &&
        typeof imported.source === "string"
      ) {
        const path = imported.source.replace(/\.[jt]s$/, "");
        if (
          path === "#lib/api/safe-read-retry" ||
          resolve(dirname(context.filename), path) === retryModule
        )
          return { retry: "shared", delay: "shared" };
      }
      if (node.type === "CallExpression" && isQueryFactory(node)) {
        const options = node.arguments.at(0);
        if (options) return optionsOf(unwrap(options));
      }
      // Imported defaults or a function result may supply or replace both
      // settings. Only fail for an override we can establish locally.
      if (node.type !== "ObjectExpression")
        return { retry: "unknown", delay: "unknown" };
      // A spread can supply the callback, key and defaults separately.
      /** @type {Options} */
      const options = {};
      for (const property of node.properties) {
        if (property.type === "SpreadElement") {
          Object.assign(options, optionsOf(unwrap(property.argument)));
          continue;
        }
        const scope = context.sourceCode.getScope(property);
        const key = getPropertyName(property, scope);
        if (key === "queryKey") options.key = true;
        if (key === "queryFn") options.query = property;
        if (key === "retry")
          options.retry =
            getStaticValue(unwrap(property.value), scope)?.value === false
              ? "disabled"
              : "custom";
        if (key === "retryDelay") options.delay = "custom";
      }
      return options;
    }

    /** @param {Node} node */
    function expressionParent(node) {
      return context.sourceCode
        .getAncestors(node)
        .findLast((ancestor) => unwrap(ancestor) === ancestor);
    }

    /** @param {Node | undefined} parent @returns {boolean} */
    function onlySpread(parent, seen = new Set()) {
      if (parent?.type === "SpreadElement") return true;
      if (
        parent?.type !== "VariableDeclarator" ||
        parent.id.type !== "Identifier" ||
        seen.has(parent)
      )
        return false;
      seen.add(parent);
      const reads = context.sourceCode
        .getDeclaredVariables(parent)
        .flatMap((variable) =>
          variable.references.filter((ref) => ref.isRead()),
        );
      return (
        reads.length > 0 &&
        reads.every(
          ({ identifier }) =>
            identifier.type === "Identifier" &&
            onlySpread(expressionParent(identifier), seen),
        )
      );
    }

    /**
     * A helper can receive the entire context. Reading only ctx.queryKey
     * or ctx.pageParam never gives it the signal.
     * @param {{pattern: import("estree").Pattern, wholeContext?: boolean, seen?: Set<Node>}} input
     * @returns {boolean}
     */
    function readsSignal({ pattern, wholeContext = true, seen = new Set() }) {
      if (seen.has(pattern)) return false;
      seen.add(pattern);
      if (pattern.type === "AssignmentPattern")
        return readsSignal({ pattern: pattern.left, wholeContext, seen });
      if (pattern.type === "ObjectPattern" && wholeContext) {
        for (const part of pattern.properties) {
          if (part.type === "RestElement")
            return readsSignal({ pattern: part.argument, seen });
          const scope = context.sourceCode.getScope(part);
          // An explicit binding removes signal from the remaining context.
          if (getPropertyName(part, scope) === "signal")
            return readsSignal({
              pattern: part.value,
              wholeContext: false,
              seen,
            });
        }
        return false;
      }
      if (pattern.type !== "Identifier") return true;
      const variable = findVariable(
        context.sourceCode.getScope(pattern),
        pattern,
      );
      if (!variable) return true;
      return variable.references.some((ref) => {
        if (!ref.isRead() || ref.identifier.type !== "Identifier") return false;
        if (!wholeContext) return true;
        const parent = expressionParent(ref.identifier);
        if (
          parent?.type === "VariableDeclarator" &&
          parent.id.type === "ObjectPattern"
        )
          return readsSignal({ pattern: parent.id, seen });
        if (
          parent?.type === "MemberExpression" &&
          parent.object === ref.identifier
        )
          return (
            getPropertyName(parent, context.sourceCode.getScope(parent)) ===
            "signal"
          );
        return true;
      });
    }

    const checked = new WeakSet();
    /** @param {Node} expression */
    function checkSignal(expression) {
      const source = sourceOf(expression);
      const definition = binding(source);
      const node =
        definition?.type === "FunctionName" ? definition.node : source;
      if (checked.has(node)) return;
      checked.add(node);
      if (node.type === "ConditionalExpression") {
        checkSignal(node.consequent);
        checkSignal(node.alternate);
      }
      if (
        node.type !== "ArrowFunctionExpression" &&
        node.type !== "FunctionDeclaration" &&
        node.type !== "FunctionExpression"
      )
        return;
      const body = node.body;
      const statement =
        body.type === "BlockStatement" && body.body.length === 1
          ? body.body[0]
          : undefined;
      const value =
        statement?.type === "ReturnStatement" ? statement.argument : body;
      if (value && getStaticValue(value, context.sourceCode.getScope(value)))
        return;
      const parameter = node.params.at(0);
      if (!parameter || !readsSignal({ pattern: parameter }))
        context.report({ node, messageId: "signal" });
    }

    return {
      ObjectExpression(node) {
        const { query, key, retry, delay } = optionsOf(node);
        const parent = expressionParent(node);
        const factory = parent && isQueryFactory(parent);
        if (!factory && (!key || !query || onlySpread(parent))) return;
        const invalid =
          retry === "custom" || (retry === "shared" && delay === "custom");
        if (!query) {
          if (invalid) context.report({ node, messageId: "retry" });
          return;
        }
        const callback = sourceOf(query.value);
        const imported = namedImport(callback);
        if (
          imported?.name === "skipToken" &&
          imported.source === "@tanstack/svelte-query"
        )
          return;
        if (invalid || !retry)
          context.report({
            node: node.properties.includes(query) ? query.key : node,
            messageId: "retry",
          });
        checkSignal(callback);
      },
    };
  },
};

export default queryOptions;
