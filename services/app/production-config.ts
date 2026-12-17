import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { z } from "zod";

// Kit handles its own hydration scripts. The early language redirect is in
// app.html, shared by prerendered and SSR pages, so it needs a stable hash.
export function languageRedirectHash(): `sha256-${string}` {
  const template = readFileSync(
    new URL("./src/app.html", import.meta.url),
    "utf8",
  );
  const script = /<script data-locales=[^>]*>([\s\S]*?)<\/script>/.exec(
    template,
  )?.[1];
  if (!script) throw new Error("Missing language redirect script in app.html");
  return `sha256-${createHash("sha256").update(script.replaceAll("\r\n", "\n")).digest("base64")}`;
}

const productionEnvironment = z
  .object({
    VITE_API_ORIGIN: z.string().transform((value, ctx) => {
      const url = URL.parse(value);
      if (
        url?.protocol !== "https:" ||
        !z.regexes.domain.test(url.hostname) ||
        (value !== url.origin && value !== `${url.origin}/`)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Expected a bare HTTPS site origin",
        });
        return z.NEVER;
      }
      return url;
    }),
    VITE_BACK_DID: z.string().startsWith("did:web:"),
    VITE_TURNSTILE_SITE_KEY: z
      .string()
      .regex(/^[\w-]{20,}$/)
      .refine((key) => !/^[123]x0{10}/.test(key)),
  })
  .refine(
    ({ VITE_API_ORIGIN, VITE_BACK_DID }) => {
      // The shared API serves requests on www but verifies the original apex DID.
      const audienceHost =
        VITE_API_ORIGIN.host === "www.agoracitizen.app"
          ? "agoracitizen.app"
          : VITE_API_ORIGIN.host;
      return VITE_BACK_DID === `did:web:${encodeURIComponent(audienceHost)}`;
    },
    { path: ["VITE_BACK_DID"] },
  );

export function checkProductionEnvironment(env: Record<string, unknown>) {
  const result = productionEnvironment.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error(
      `Missing or invalid production configuration: ${fields.join(", ")}`,
    );
  }
}
