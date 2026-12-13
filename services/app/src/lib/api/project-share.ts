import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementShareListing,
  postApiV1ProjectManagementShareRead,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementShareListingData,
  PostApiV1ProjectManagementShareReadResponse,
} from "./generated/types.gen.js";
import { projectManagementSettingsKey } from "./project-management-cache.js";
import {
  clearUnavailableProjectSettings,
  isProjectSettingsUnavailable,
} from "./project-management-settings.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ShareSettings = PostApiV1ProjectManagementShareReadResponse;
export type ListingChange =
  PostApiV1ProjectManagementShareListingData["body"]["change"];

export function projectShareOptions({
  client,
  userId,
  projectManagementSlugId,
  locale,
  current,
  onSessionError,
}: {
  client: Client | undefined;
  userId: string;
  projectManagementSlugId: string;
  locale: Locale;
  current: () => boolean;
  onSessionError: (error: unknown) => void;
}) {
  // Use the settings prefix so list/overview denials and account changes
  // remove invitation data and cancel pending reads across all locales.
  const queryKey = [
    projectManagementSettingsKey,
    userId,
    projectManagementSlugId,
    "share",
    locale,
  ];
  return queryOptions({
    queryKey,
    ...safeReadRetry,
    queryFn: !client
      ? skipToken
      : async ({ signal, client: cache }): Promise<ShareSettings | null> => {
          try {
            const { data } = await postApiV1ProjectManagementShareRead({
              client,
              signal,
              headers: apiLanguageHeaders(locale),
              body: { projectManagementSlugId },
              throwOnError: true,
            });
            signal.throwIfAborted();
            if (!current()) throw new SessionChangedError();
            return data;
          } catch (error) {
            if (signal.aborted || !current()) throw error;
            onSessionError(error);
            if (!isProjectSettingsUnavailable(error)) throw error;
            clearUnavailableProjectSettings({
              cache,
              userId,
              projectManagementSlugId,
              readingQueryKey: queryKey,
            });
            return null;
          }
        },
  });
}

export async function saveProjectListing({
  client,
  projectManagementSlugId,
  change,
  locale,
}: {
  client: Client;
  projectManagementSlugId: string;
  change: ListingChange;
  locale: Locale;
}) {
  const { data } = await postApiV1ProjectManagementShareListing({
    client,
    headers: apiLanguageHeaders(locale),
    body: { projectManagementSlugId, change },
    throwOnError: true,
  });
  return data;
}
