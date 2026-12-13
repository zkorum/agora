import { isUncertainWrite } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationDraftMappingPublish } from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftMappingPublishData,
  PostApiV1ConversationDraftMappingResolveResponse,
} from "./generated/types.gen.js";

export type MappingDraftResolution =
  PostApiV1ConversationDraftMappingResolveResponse;

export async function publishMappingDraft({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ConversationDraftMappingPublishData["body"];
}) {
  try {
    const { data } = await postApiV1ConversationDraftMappingPublish({
      client,
      body,
      throwOnError: true,
    });
    return data.success
      ? ({
          kind: "published",
          conversationSlugId: data.conversationSlugId,
        } as const)
      : ({ kind: "rejected", failure: data.failure } as const);
  } catch (error) {
    if (isUncertainWrite(error)) return { kind: "unconfirmed" } as const;
    throw error;
  }
}
