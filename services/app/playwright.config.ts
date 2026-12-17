import { defineConfig } from "@playwright/test";

import { apiTests } from "./playwright.api.config.js";
import { participantProjectTests } from "./playwright.participant-project.config.js";

export default defineConfig({
  use: { baseURL: "http://localhost:4173" },
  webServer: {
    command: "pnpm build && pnpm preview",
    port: 4173,
    env: { VITE_SENTRY_ENABLED: "false" },
  },
  testDir: "tests",
  testMatch: "**/*.test.ts",
  testIgnore: [...apiTests, ...participantProjectTests],
});
