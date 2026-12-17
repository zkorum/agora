import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { opinionLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1OpinionFetchBySlugIdList } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export const linkedOpinionKey = "linked-opinion";

export interface LinkedOpinionScope {
  client: Client | undefined;
  userId: string | undefined;
  locale: Locale;
  conversationSlugId: string;
  opinionSlugId: string | undefined;
}

export function linkedOpinionOptions({
  client,
  userId,
  locale,
  conversationSlugId,
  opinionSlugId,
}: LinkedOpinionScope) {
  return {
    ...safeReadRetry,
    // A statement may be hidden while the reader is away. Keep it through
    // active refreshes, but recheck visibility before showing it on reentry.
    gcTime: 0,
    // The card includes snapshot counts subject to the same visibility
    // restrictions as a paged statement, even when pinned after publication.
    meta: { participantMethodReportSlugId: conversationSlugId },
    queryKey: [
      linkedOpinionKey,
      userId,
      locale,
      conversationSlugId,
      opinionSlugId,
    ],
    enabled: client !== undefined && opinionSlugId !== undefined,
    async queryFn({ signal }: { signal: AbortSignal }) {
      if (!client || !opinionSlugId) return null;
      try {
        const { data } = await postApiV1OpinionFetchBySlugIdList({
          client,
          body: { opinionSlugIdList: [opinionSlugId] },
          headers: opinionLanguageHeaders(locale),
          signal,
          throwOnError: true,
        });
        return (
          data.find(
            (target) =>
              target.conversationSlugId === conversationSlugId &&
              target.opinion.opinionSlugId === opinionSlugId,
          )?.opinion ?? null
        );
      } catch (error) {
        if (hasHttpStatus(error, [403, 404, 410])) return null;
        throw error;
      }
    },
  };
}
