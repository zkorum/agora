import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "../api/openapi-zkorum.json",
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
