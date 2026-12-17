import { defineConfig } from "@hey-api/openapi-ts";

// Fastify emits nullable string enums without a null member. Hey API 0.99
// ignores nullable on enums but preserves it on unions, including inline ones.
function normalizeNullableEnums(node: unknown): void {
  if (!node || typeof node !== "object") return;
  if (
    "nullable" in node &&
    node.nullable === true &&
    "type" in node &&
    node.type === "string" &&
    "enum" in node &&
    Array.isArray(node.enum) &&
    !node.enum.includes(null)
  ) {
    Object.assign(node, { anyOf: [{ type: "string", enum: node.enum }] });
    Reflect.deleteProperty(node, "enum");
    return;
  }
  for (const value of Object.values(node)) normalizeNullableEnums(value);
}

export default defineConfig({
  input: "../api/openapi-zkorum.json",
  parser: {
    patch: normalizeNullableEnums,
    filters: {
      operations: {
        // Legacy Vue administration, creation, editing and analysis contracts.
        exclude: [
          "/^POST /api/v1/administrator/premium-entitlement//",
          "/^POST /api/v1/administrator/project/(create|update|language-settings/update)$/",
          "/^POST /api/v1/administrator/organization/no-project-email-updates//",
          "POST /api/v1/administrator/organization/get-all-organizations",
          "POST /api/v1/administrator/organization/get-organization-options",
          "POST /api/v1/administrator/organization/get-project-owner-options",
          "POST /api/v1/administrator/organization/get-organization-details",
          "POST /api/v1/management/access",
          "POST /api/v1/premium-feature/access/check",
          "POST /api/v1/project/create-options/list",
          "POST /api/v1/conversation/get-for-edit",
          "POST /api/v1/conversation/update",
          "POST /api/v1/opinion/fetch-analysis-frame-manifest-by-conversation",
        ],
      },
    },
  },
  output: { path: "src/lib/api/generated", importFileExtension: ".js" },
  plugins: [
    "@hey-api/typescript",
    "@hey-api/client-fetch",
    {
      name: "zod",
      requests: false,
      dates: { offset: true },
      "~resolvers": {
        enum: ({ $, schema, plugin }) => {
          // OpenAPI 3.0 encodes null-only as nullable + enum: [null].
          // 0.99.0's default Zod resolver widens this enum to z.unknown().
          if (schema.items?.length === 1 && schema.items[0].type === "null") {
            return $.call($.expr(plugin.imports.z).attr("null"));
          }
        },
      },
    },
    // SSR callers must supply their own client instead of configuring a singleton.
    { name: "@hey-api/sdk", client: false, validator: { response: "zod" } },
  ],
});
