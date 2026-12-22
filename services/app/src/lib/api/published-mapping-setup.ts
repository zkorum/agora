import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementMappingResultPreferenceGet,
  postApiV1ConversationManagementMappingSetup,
  postApiV1ConversationManagementParticipationModeGet,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementActivitySaveData,
  PostApiV1ConversationManagementMappingResultPreferenceGetResponse,
  PostApiV1ConversationManagementMappingSetupResponse,
  PostApiV1ConversationManagementParticipationModeGetResponse,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const publishedMappingSetupKey = "published-mapping-setup";
export const participationSettingsKey = "published-participation-settings";
export const mappingResultPreferenceKey = "published-mapping-result-preference";
export type PublishedMappingSetup =
  PostApiV1ConversationManagementMappingSetupResponse;
export type ParticipationSettings =
  PostApiV1ConversationManagementParticipationModeGetResponse;
export type MappingResultPreference =
  PostApiV1ConversationManagementMappingResultPreferenceGetResponse;
interface ReadScope {
  client: Client | undefined;
  getUserId: () => string | undefined;
  conversationSlugId: string;
  locale: Locale;
  onSessionError: (error: unknown) => void;
}

function clearUnavailableMapping({
  cache,
  userId,
  conversationSlugId,
  reading,
}: {
  cache: QueryClient;
  userId: string;
  conversationSlugId: string;
  reading?: { key: string; language: string };
}) {
  for (const key of [
    publishedMappingSetupKey,
    participationSettingsKey,
    mappingResultPreferenceKey,
  ]) {
    const filters = {
      queryKey: [key, userId, conversationSlugId],
      predicate: (q: { queryKey: readonly unknown[] }) =>
        key !== reading?.key || q.queryKey[3] !== reading.language,
    };
    void cache.cancelQueries(filters);
    cache.setQueriesData(filters, "unavailable");
  }
}

/** A 403 on a Mapping write can mean the bookmark is readable but editing
 * is locked. Only confirmed loss of read access
 * should evict the authorized views without another read. */
export function clearDeniedMappingAccess({
  status,
  ...scope
}: Pick<
  Parameters<typeof clearUnavailableMapping>[0],
  "cache" | "userId" | "conversationSlugId"
> & { status: number | undefined }) {
  if (status !== 401 && status !== 404) return false;
  clearUnavailableMapping(scope);
  return true;
}

function publishedMappingOptions<T>({
  client,
  getUserId,
  conversationSlugId,
  locale,
  onSessionError,
  key,
  read,
}: ReadScope & {
  key: string;
  read: (options: {
    client: Client;
    headers: Record<string, string>;
    body: { conversationSlugId: string };
    signal: AbortSignal;
    throwOnError: true;
  }) => Promise<{ data: T }>;
}) {
  const userId = getUserId();
  const resource = [key, userId, conversationSlugId];
  const headers = apiLanguageHeaders(locale);
  const language = headers["Accept-Language"];
  return queryOptions({
    queryKey: [...resource, language],
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: conversationSlugId,
    },
    queryFn:
      client && userId
        ? async ({ signal, client: cache }) => {
            try {
              const { data } = await read({
                client,
                signal,
                headers,
                body: { conversationSlugId },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              if (!hasHttpStatus(error, [400, 401, 403, 404])) throw error;
              clearUnavailableMapping({
                cache,
                userId,
                conversationSlugId,
                reading: { key, language },
              });
              return "unavailable" as const;
            }
          }
        : skipToken,
    staleTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    ...safeReadRetry,
  });
}

export function publishedMappingSetupOptions(scope: ReadScope) {
  return publishedMappingOptions({
    ...scope,
    key: publishedMappingSetupKey,
    read: (options) => postApiV1ConversationManagementMappingSetup(options),
  });
}

export function participationSettingsOptions(scope: ReadScope) {
  return publishedMappingOptions({
    ...scope,
    key: participationSettingsKey,
    read: (options) =>
      postApiV1ConversationManagementParticipationModeGet(options),
  });
}

export function mappingResultPreferenceOptions(scope: ReadScope) {
  return publishedMappingOptions({
    ...scope,
    key: mappingResultPreferenceKey,
    read: (options) =>
      postApiV1ConversationManagementMappingResultPreferenceGet(options),
  });
}

export type MappingSetupChanges = NonNullable<
  Extract<
    PostApiV1ConversationManagementActivitySaveData["body"],
    { method: "polis" }
  >["setup"]
>;
