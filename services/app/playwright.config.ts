import { defineConfig } from "@playwright/test";

export default defineConfig({
  use: { baseURL: "http://localhost:4173" },
  webServer: {
    command: "pnpm build && pnpm preview",
    port: 4173,
    env: { VITE_SENTRY_ENABLED: "false" },
  },
  testDir: "tests",
  testMatch: "**/*.test.ts",
  testIgnore: [
    "**/*-mock.test.ts",
    "**/feed-head-recovery.test.ts",
    "**/browser-ucan.test.ts",
    "**/email-sign-in.test.ts",
    "**/phone-sign-in.test.ts",
    "**/session-recovery.test.ts",
    "**/notifications.test.ts",
  ],
});
