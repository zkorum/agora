import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import adapter from "@sveltejs/adapter-netlify";
import { enhancedImages } from "@sveltejs/enhanced-img";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

import { browserBuildOptions, browserOptimizeDeps } from "./browser-targets.js";
import { createParaglidePlugin } from "./paraglide.js";

export default defineConfig({
  optimizeDeps: browserOptimizeDeps,
  build: {
    ...browserBuildOptions,
    sourcemap: true,
  },
  resolve: {
    // Netlify installs this app's dependencies, not the sibling shared package.
    dedupe: ["html-to-text", "libphonenumber-js", "sanitize-html", "zod"],
  },
  plugins: [
    sentrySvelteKit({
      org: "zkorum",
      project: "agora-app-v2",
      adapter: "other",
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
