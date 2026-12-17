import assert from "node:assert/strict";

import { z } from "zod";

// Exercise the generated function with require(ESM) disabled, as on Lambda.
// /home only redirects; /manage actually loads the workspace dependencies.
const entry = new URL(
  "../.netlify/v1/functions/sveltekit-render.mjs",
  import.meta.url,
);
const { default: render } = z
  .object({
    default: z.function({
      input: [z.instanceof(Request), z.object({ ip: z.string() })],
    }),
  })
  .parse(await import(entry.href));
const request = new Request("https://example.test/manage", {
  headers: { accept: "text/html" },
});
const response = await render(request, { ip: "127.0.0.1" });
assert(response instanceof Response);
assert.equal(response.status, 200, "Netlify SSR failed for /manage");
assert.match(await response.text(), /<html\b/i);
