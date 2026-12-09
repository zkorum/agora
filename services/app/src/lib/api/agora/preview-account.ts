import { workspaceMockLoaders } from "./load-projects-mock.js";
import type { createPreviewProfile } from "./mock/preview-profile.svelte.js";

export type PreviewProfile = ReturnType<typeof createPreviewProfile>;

// A local workspace identity, never a UCAN principal or an API user ID.
export const jamie = {
  userId: "fixture:jamie",
  username: "jamie",
  email: "jamie@example.org",
} as const;
export const previewAccount = workspaceMockLoaders ? jamie : undefined;

export const previewAccountStorageKey = "agora:preview-account:v1";
export const previewLanguageStorageKey =
  "agora:preview-spoken-languages:v1:fixture:jamie";
