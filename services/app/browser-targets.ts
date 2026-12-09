import { fileURLToPath } from "node:url";

import type { BuildOptions } from "vite";

// Sentry 11 no longer supports Safari/iOS Safari 14. Keep JS and CSS aligned.
const browserTargets = ["es2020", "chrome86", "safari15", "firefox91"];

// htmlparser2 (sanitize-html) calls Object.hasOwn when parsing attributes.
// Resolve in the app even when the importing module lives in shared sources.
// Rolldown injects a local import; browser globals remain unchanged.
const rolldownOptions = {
  transform: {
    inject: { "Object.hasOwn": fileURLToPath(import.meta.resolve("hasown")) },
  },
};
export const browserOptimizeDeps = { rolldownOptions };

export const browserBuildOptions = {
  target: browserTargets,
  cssTarget: browserTargets,
  rolldownOptions,
} satisfies BuildOptions;
