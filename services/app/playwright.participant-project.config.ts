import { defineConfig } from "@playwright/test";

const port = Number(process.env.PARTICIPANT_PROJECT_TEST_PORT ?? 4197);
const baseURL = `http://127.0.0.1:${String(port)}`;

export const participantProjectTests = [
  "**/participation-history.test.ts",
  "**/participant-project-page.test.ts",
  "**/public-organization-page.test.ts",
  "**/explore-projects.test.ts",
];

export default defineConfig({
  use: { baseURL },
  // HTTP fixtures bind the port configured in the app.
  workers: 1,
  testDir: "tests",
  testMatch: participantProjectTests,
  webServer: {
    command: `pnpm dev --host 127.0.0.1 --port ${String(port)} --strictPort`,
    url: baseURL,
    env: {
      AGORA_PLAYWRIGHT: "true",
      VITE_API_ORIGIN: `http://127.0.0.1:${String(port + 1)}`,
      VITE_PROJECT_DOCUMENT_ORIGIN: "https://documents.example.test",
      VITE_SENTRY_ENABLED: "false",
    },
  },
});
