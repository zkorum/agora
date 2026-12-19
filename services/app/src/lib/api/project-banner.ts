import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import { generateRandomSlugId } from "../../../../shared/src/slugId.js";
import { ApiRequestError } from "./api-request-error.js";
import { refreshExploreProjects } from "./explore-projects.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementBannerRead,
  postApiV1ProjectManagementBannerSave,
  postApiV1ProjectManagementBannerUpload,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementBannerReadResponse,
  PostApiV1ProjectManagementBannerSaveData,
} from "./generated/types.gen.js";
import { refreshOrganizationProjectListings } from "./organization-pages.js";
import {
  projectManagementListKey,
  projectManagementSettingsKey,
} from "./project-management-cache.js";
import { isProjectSettingsUnavailable } from "./project-management-settings.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type ProjectBannerState = PostApiV1ProjectManagementBannerReadResponse;
export type SaveProjectBanner =
  PostApiV1ProjectManagementBannerSaveData["body"];
export const saveProjectBanner = postApiV1ProjectManagementBannerSave;

export function invalidateProjectBannerViews({
  cache,
  userId,
}: {
  cache: QueryClient;
  userId: string;
}) {
  const discovery = { cache, unlistedPublicSlug: undefined };
  void refreshExploreProjects(discovery);
  void refreshOrganizationProjectListings(discovery);
  // Activity previews re-read on open. Standalone activities share the
  // participant project cache, which can stay fresh across visits.
  for (const queryKey of [
    [projectManagementListKey, userId],
    ["participant-project-page"],
  ]) {
    // Invalidation alone can reuse an initial request started before the save.
    void cache.cancelQueries({ queryKey });
    void cache.invalidateQueries({ queryKey });
  }
}

export function matchesProjectBanner({
  state,
  change,
}: {
  state: ProjectBannerState;
  change: SaveProjectBanner["change"];
}): boolean {
  switch (change.kind) {
    case "replace":
      return state.banner?.assetSlugId === change.assetSlugId;
    case "gradient":
      return !state.banner && state.gradient === change.gradient;
    case "remove":
      return !state.banner && state.gradient === undefined;
  }
}

export function projectBannerOptions({
  client,
  userId,
  projectSlugId,
  refetchOnReconnect,
  verifyScope,
  onError,
  onDenied,
}: {
  client: Client | undefined;
  userId: string;
  projectSlugId: string;
  refetchOnReconnect: boolean;
  verifyScope: (signal: AbortSignal) => void;
  onError: (error: unknown) => void;
  onDenied: (queryKey: readonly unknown[]) => void;
}) {
  const queryKey = [
    projectManagementSettingsKey,
    userId,
    projectSlugId,
    "banner",
  ] as const;
  return queryOptions({
    queryKey,
    queryFn: client
      ? async ({ signal }): Promise<ProjectBannerState | null> => {
          try {
            const { data } = await postApiV1ProjectManagementBannerRead({
              client,
              body: { projectSlugId },
              signal,
              throwOnError: true,
            });
            verifyScope(signal);
            return data;
          } catch (error) {
            verifyScope(signal);
            onError(error);
            if (!isProjectSettingsUnavailable(error)) throw error;
            onDenied(queryKey);
            return null;
          }
        }
      : skipToken,
    refetchOnReconnect,
    ...safeReadRetry,
  });
}

export async function uploadProjectBanner({
  client,
  projectSlugId,
  file,
  signal,
}: {
  client: Client;
  projectSlugId: string;
  file: File;
  signal: AbortSignal;
}) {
  const assetSlugId = generateRandomSlugId(16);
  const { data } = await postApiV1ProjectManagementBannerUpload({
    client,
    body: { projectSlugId, file, assetSlugId },
    signal,
    throwOnError: true,
  });
  if (data.assetSlugId !== assetSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return assetSlugId;
}
