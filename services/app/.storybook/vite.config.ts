import { fileURLToPath } from "node:url";

import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

import {
  browserBuildOptions,
  browserOptimizeDeps,
} from "../browser-targets.js";
import { createParaglidePlugin } from "../paraglide.js";

export default defineConfig(({ command, isPreview }) => ({
  define: command === "build" ? { __SVELTEKIT_PAYLOAD__: "{}" } : {},
  build: browserBuildOptions,
  optimizeDeps: browserOptimizeDeps,
  server: {
    watch: {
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
    !isPreview &&
      sveltekit({
        preprocess: vitePreprocess(),
        outDir: ".svelte-kit/storybook",
        files: { params: "src/params.ts" },
      }),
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
}));
