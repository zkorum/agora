import { defineConfig } from "@playwright/test";

export const apiTests = [
  "**/account-deletion.test.ts",
  "**/browse-translations.test.ts",
  "**/feed-head-recovery.test.ts",
  "**/browser-ucan.test.ts",
  "**/email-sign-in.test.ts",
  "**/email-updates.test.ts",
  "**/phone-sign-in.test.ts",
  "**/session-recovery.test.ts",
  "**/project-creation.test.ts",
  "**/project-conversation-order.test.ts",
  "**/project-moderation-access.test.ts",
  "**/project-overview.test.ts",
  "**/project-settings.test.ts",
  "**/project-share.test.ts",
  "**/mapping-draft-publication.test.ts",
  "**/draft-practice-preview.test.ts",
  "**/published-qv-survey.test.ts",
  "**/organization-profile-edit.test.ts",
  "**/organization-invitation-review.test.ts",
  "**/organization-memberships.test.ts",
  "**/organization-settings.test.ts",
  "**/project-ownership-invitation.test.ts",
  "**/project-ownership-settings.test.ts",
  "**/organization-roster.test.ts",
  "**/notifications.test.ts",
];

export default defineConfig({
  use: { baseURL: "http://127.0.0.1:4177" },
  testDir: "tests",
  testMatch: apiTests,
  webServer: {
    command: "pnpm dev --host 127.0.0.1 --port 4177 --strictPort",
    port: 4177,
    env: {
      AGORA_PLAYWRIGHT: "true",
      VITE_API_ORIGIN: "http://127.0.0.1:4185",
      VITE_TURNSTILE_SITE_KEY: "test-site-key",
      VITE_SENTRY_ENABLED: "false",
    },
  },
});
