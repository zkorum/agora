import { queryOptions } from "@tanstack/svelte-query";

import { isUncertainWrite } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementOwnerPreferenceGet,
  postApiV1ProjectManagementOwnerPreferenceSet,
} from "./generated/sdk.gen.js";
import { projectCreationOptionsKey } from "./project-creation.js";
import { safeReadRetry } from "./safe-read-retry.js";

export function projectOwnerPreferenceOptions({
  client,
  userId,
}: {
  client: Client;
  userId: string;
}) {
  return queryOptions({
    queryKey: [projectCreationOptionsKey, userId, "explicit-preference"],
    meta: { privateResultsUserId: userId },
    queryFn: async ({ signal }) =>
      (
        await postApiV1ProjectManagementOwnerPreferenceGet({
          client,
          body: {},
          signal,
          throwOnError: true,
        })
      ).data,
    ...safeReadRetry,
    staleTime: 0,
    gcTime: 0,
  });
}

export async function saveProjectOwnerPreference({
  client,
  organizationSlugId,
}: {
  client: Client;
  organizationSlugId: string;
}): Promise<"confirmed" | "check"> {
  try {
    const { data } = await postApiV1ProjectManagementOwnerPreferenceSet({
      client,
      body: { organizationSlugId },
      throwOnError: true,
    });
    return data.preferredOrganizationSlugId === organizationSlugId
      ? "confirmed"
      : "check";
  } catch (error) {
    if (isUncertainWrite(error)) return "check";
    throw error;
  }
}
