import { defineConfig } from "@playwright/test";

export default defineConfig({
  use: { baseURL: "http://127.0.0.1:4177" },
  testDir: "tests",
  testMatch: [
    "**/feed-head-recovery.test.ts",
    "**/browser-ucan.test.ts",
    "**/email-sign-in.test.ts",
    "**/phone-sign-in.test.ts",
    "**/session-recovery.test.ts",
    "**/notifications.test.ts",
  ],
  webServer: {
    command: "pnpm dev --host 127.0.0.1 --port 4177 --strictPort",
    port: 4177,
    env: {
      VITE_API_ORIGIN: "http://127.0.0.1:4185",
      VITE_TURNSTILE_SITE_KEY: "test-site-key",
      VITE_SENTRY_ENABLED: "false",
    },
  },
});
