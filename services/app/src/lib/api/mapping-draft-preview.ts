import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import {
  clearUnavailableDraftReads,
  mappingDraftPreviewKey,
} from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationDraftMappingPreview } from "./generated/sdk.gen.js";
import type { PostApiV1ConversationDraftMappingPreviewResponse } from "./generated/types.gen.js";
import { mappingDraftKey } from "./mapping-draft.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type MappingDraftPreview = Extract<
  PostApiV1ConversationDraftMappingPreviewResponse,
  { kind: "draft" }
>;

export function mappingDraftPreviewQuery({
  client,
  getUserId,
  draftSlugId,
  locale,
  open,
  onSessionError,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  draftSlugId: string;
  locale: Locale;
  open: boolean;
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  const key = mappingDraftPreviewKey({ userId, draftSlugId });
  const language = headers["Accept-Language"];
  return queryOptions({
    queryKey: [...key, language],
    meta: { privateResultsUserId: userId, previewDraftSlugId: draftSlugId },
    enabled: open,
    queryFn:
      client && userId
        ? async ({
            signal,
            client: cache,
          }): Promise<PostApiV1ConversationDraftMappingPreviewResponse> => {
            if (userId !== getUserId()) throw new SessionChangedError();
            let result: PostApiV1ConversationDraftMappingPreviewResponse;
            try {
              const { data } = await postApiV1ConversationDraftMappingPreview({
                client,
                body: { draftSlugId },
                headers,
                signal,
                throwOnError: true,
              });
              result = data;
            } catch (error) {
              if (signal.aborted || userId !== getUserId()) throw error;
              onSessionError(error);
              if (!hasHttpStatus(error, [400, 401, 403, 404])) throw error;
              result = { kind: "unavailable" };
            }
            if (signal.aborted || userId !== getUserId())
              throw new SessionChangedError();
            if (result.kind === "unavailable") {
              clearUnavailableDraftReads({
                cache,
                filters: {
                  queryKey: key,
                  predicate: (query) => query.queryKey.at(-1) !== language,
                },
              });
              // Publication also ends preview access. Clear private editor
              // content now; let the active bookmark discover its destination.
              const editors = {
                queryKey: [mappingDraftKey, userId, draftSlugId],
              };
              clearUnavailableDraftReads({ cache, filters: editors });
              void cache.invalidateQueries(editors);
            }
            return result;
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}
