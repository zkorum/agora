import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { generateRandomSlugId } from "../../../../shared/src/slugId.js";
import { ApiRequestError } from "./api-request-error.js";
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
import { projectManagementSettingsKey } from "./project-management-cache.js";
import { isProjectSettingsUnavailable } from "./project-management-settings.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type ProjectBannerState = PostApiV1ProjectManagementBannerReadResponse;
export type SaveProjectBanner =
  PostApiV1ProjectManagementBannerSaveData["body"];
export const saveProjectBanner = postApiV1ProjectManagementBannerSave;

export function projectBannerOptions({
  client,
  userId,
  projectManagementSlugId,
  refetchOnReconnect,
  verifyScope,
  onError,
  onDenied,
}: {
  client: Client | undefined;
  userId: string;
  projectManagementSlugId: string;
  refetchOnReconnect: boolean;
  verifyScope: (signal: AbortSignal) => void;
  onError: (error: unknown) => void;
  onDenied: (queryKey: readonly unknown[]) => void;
}) {
  const queryKey = [
    projectManagementSettingsKey,
    userId,
    projectManagementSlugId,
    "banner",
  ] as const;
  return queryOptions({
    queryKey,
    queryFn: client
      ? async ({ signal }): Promise<ProjectBannerState | null> => {
          try {
            const { data } = await postApiV1ProjectManagementBannerRead({
              client,
              body: { projectManagementSlugId },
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
  projectManagementSlugId,
  file,
  signal,
}: {
  client: Client;
  projectManagementSlugId: string;
  file: File;
  signal: AbortSignal;
}) {
  const assetSlugId = generateRandomSlugId(16);
  const { data } = await postApiV1ProjectManagementBannerUpload({
    client,
    body: { projectManagementSlugId, file, assetSlugId },
    signal,
    throwOnError: true,
  });
  if (data.assetSlugId !== assetSlugId)
    throw new ApiRequestError({ kind: "invalid-response" });
  return assetSlugId;
}
