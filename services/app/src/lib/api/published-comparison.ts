import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementComparisonsModerationChange,
  postApiV1ConversationManagementComparisonsSetup,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationManagementComparisonsModerationChangeData,
  PostApiV1ConversationManagementComparisonsModerationListResponse,
  PostApiV1ConversationManagementComparisonsSetupResponse,
} from "./generated/types.gen.js";
import {
  type PublishedActivityRead,
  publishedManagementOptions,
} from "./published-management-query.js";

export type PublishedComparisonSetup = Extract<
  PostApiV1ConversationManagementComparisonsSetupResponse,
  { kind: "comparisons" }
>;
export const publishedComparisonSetupKey = "published-comparison-setup";

export function publishedComparisonSetupOptions(scope: PublishedActivityRead) {
  return publishedManagementOptions({
    scope,
    key: publishedComparisonSetupKey,
    unavailable: { kind: "unavailable" },
    deniedStatuses: [400, 401, 403, 404],
    read: (options) =>
      postApiV1ConversationManagementComparisonsSetup({
        ...options,
        body: { conversationSlugId: scope.conversationSlugId },
      }),
  });
}

export type ComparisonModerationItem = Extract<
  PostApiV1ConversationManagementComparisonsModerationListResponse,
  { kind: "comparisons" }
>["items"][number];
export type ComparisonModerationChange =
  PostApiV1ConversationManagementComparisonsModerationChangeData["body"];

export async function changeComparisonModeration({
  client,
  body,
}: {
  client: Client;
  body: ComparisonModerationChange;
}) {
  await postApiV1ConversationManagementComparisonsModerationChange({
    client,
    body,
    throwOnError: true,
  });
}
