import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import adapter from "@sveltejs/adapter-netlify";
import { enhancedImages } from "@sveltejs/enhanced-img";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

import { browserBuildOptions, browserOptimizeDeps } from "./browser-targets.js";
import { createParaglidePlugin } from "./paraglide.js";
import {
  checkProductionEnvironment,
  languageRedirectHash,
} from "./production-config.js";

export default defineConfig({
  // A catalog rebuild can hot-replace the workspace mid-test, losing the
  // guest's in-memory invitation history without a document navigation.
  server: process.env.AGORA_PLAYWRIGHT === "true" ? { hmr: false } : undefined,
  optimizeDeps: {
    ...browserOptimizeDeps,
    // Discovering Share's QR encoder on the first activity visit would make
    // the dev server reload the document and discard guest invitation history.
    include: ["qrcode"],
  },
  build: {
    ...browserBuildOptions,
    sourcemap: true,
  },
  ssr: {
    // Netlify Functions can disable require(ESM). Bundle the CommonJS
    // sanitizer and its ESM parser together instead of loading them at runtime.
    noExternal: ["sanitize-html", "htmlparser2"],
  },
  resolve: {
    // Netlify installs this app's dependencies, not the sibling shared package.
    dedupe: [
      "html-to-text",
      "libphonenumber-js",
      "sanitize-html",
      "uint8arrays",
      "zod",
    ],
  },
  plugins: [
    {
      name: "check-production-environment",
      apply: "build",
      buildStart() {
        const { env, mode } = this.environment.config;
        const context = process.env.CONTEXT;
        if (
          context === "production" ||
          (!context && mode === "production" && env.VITE_STAGING !== "true")
        ) {
          checkProductionEnvironment(env);
        }
      },
    },
    sentrySvelteKit({
      org: "zkorum",
      project: "agora-app-v2",
      adapter: "other",
      // Wrapping universal loaders eagerly imports the browser SDK on every
      // product route. The client error hook loads it on demand instead.
      autoInstrument: { load: false },
      autoUploadSourceMaps: process.env.SENTRY_UPLOAD_SOURCEMAPS !== "false",
      sourcemaps: {
        assets: [".netlify/**/*", "build/**/*"],
        filesToDeleteAfterUpload: ["**/*.map"],
      },
    }),
    createParaglidePlugin(),
    tailwindcss(),
    enhancedImages(),
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: adapter({ publish: "build" }),
      csp: {
        mode: "auto",
        directives: {
          "base-uri": ["none"],
          "object-src": ["none"],
          "form-action": ["self"],
          "script-src": [
            "self",
            "https://challenges.cloudflare.com",
            languageRedirectHash(),
          ],
          "frame-src": [
            "self",
            "https://challenges.cloudflare.com",
            "https://www.youtube.com",
            "https://www.youtube-nocookie.com",
          ],
        },
      },
      files: { params: "src/params.ts" },
      paths: {
        origin: "https://www.agoracitizen.network",
      },
      alias: {
        $ui: "src/lib/ui",
        $components: "src/lib/components",
        $logic: "src/lib/logic",
        $state: "src/lib/state",
        $server: "src/lib/server",
      },
      tracing: {
        server: true,
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts", "eslint/**/*.test.ts"],
  },
});
