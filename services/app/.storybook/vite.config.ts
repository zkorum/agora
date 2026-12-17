import { fileURLToPath } from "node:url";

import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

import {
  browserBuildOptions,
  browserOptimizeDeps,
} from "../browser-targets.js";
import { createParaglidePlugin } from "../paraglide.js";

// Deliberately independent of the production Kit/Netlify/Sentry configuration.
export default defineConfig({
  build: browserBuildOptions,
  optimizeDeps: browserOptimizeDeps,
  server: {
    watch: {
      // Production verification must not trigger reloads for every generated page.
      ignored: [
        "**/build/**",
        "**/.netlify/**",
        "**/.svelte-kit/**",
        "**/storybook-static/**",
      ],
    },
  },
  plugins: [
    createParaglidePlugin(),
    svelte({ configFile: false, preprocess: vitePreprocess() }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      $ui: fileURLToPath(new URL("../src/lib/ui", import.meta.url)),
      $components: fileURLToPath(
        new URL("../src/lib/components", import.meta.url),
      ),
      $logic: fileURLToPath(new URL("../src/lib/logic", import.meta.url)),
      $state: fileURLToPath(new URL("../src/lib/state", import.meta.url)),
    },
  },
});
