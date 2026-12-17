import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createPublicConversationPageClient } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { GatheringAnalysisResponse } from "./gathering-analysis.js";
import { readPublicGatheringResponses } from "./gathering-participant-read.js";
import { postApiV1ConversationParticipantGatheringReport } from "./generated/sdk.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export function gatheringAmendmentPreviewOptions({
  sourceConversationSlugId,
  selection,
  locale,
}: {
  sourceConversationSlugId: string | undefined;
  selection?: readonly { responseSlugId: string; sourceVersion: string }[];
  locale: Locale;
}) {
  // A signed facilitator could read private or personal responses through the
  // list endpoint. The practice participant may only see the public collection.
  const client = createPublicConversationPageClient(globalThis.fetch);
  return queryOptions({
    queryKey: [
      "amendment-preview",
      sourceConversationSlugId,
      selection,
      locale,
    ],
    ...safeReadRetry,
    gcTime: 0,
    refetchOnReconnect: true,
    refetchInterval: 15000,
    queryFn:
      client && sourceConversationSlugId
        ? async ({ signal }) => {
            const readVisibility = async () => {
              const { data } =
                await postApiV1ConversationParticipantGatheringReport({
                  client,
                  headers: apiLanguageHeaders(locale),
                  body: { conversationSlugId: sourceConversationSlugId },
                  signal,
                  throwOnError: true,
                });
              return data.collectionRestriction;
            };
            const restriction = await readVisibility();
            if (restriction)
              return { kind: "restricted", restriction } as const;
            const rows = await readPublicGatheringResponses({
              client,
              conversationSlugId: sourceConversationSlugId,
              locale,
              signal,
            });
            // A paginated read can straddle a change of source visibility.
            const latest = await readVisibility();
            if (latest)
              return { kind: "restricted", restriction: latest } as const;
            // Publication copies the whole linked source in ascending response
            // order; for an explicit selection it preserves the pinned order.
            const ordered = selection ? [] : rows.reverse();
            if (selection) {
              const bySlug = new Map(
                rows.map((row) => [row.responseSlugId, row]),
              );
              for (const pin of selection) {
                const row = bySlug.get(pin.responseSlugId);
                if (row?.sourceVersion !== pin.sourceVersion)
                  return { kind: "changed" } as const;
                ordered.push(row);
              }
            }
            const responses: GatheringAnalysisResponse[] = ordered.map(
              ({ answers, savedAt, isSeed }, index) => ({
                answers,
                savedAt,
                isSeed,
                responseSlugId: `source-response-${index}`,
              }),
            );
            return { kind: "public", responses } as const;
          }
        : skipToken,
  });
}
