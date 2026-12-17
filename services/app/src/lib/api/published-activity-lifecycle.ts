import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationClose,
  postApiV1ConversationOpen,
} from "./generated/sdk.gen.js";

export async function changePublishedActivityLifecycle({
  client,
  conversationSlugId,
  isClosed,
}: {
  client: Client;
  conversationSlugId: string;
  isClosed: boolean;
}) {
  const change = isClosed
    ? postApiV1ConversationClose
    : postApiV1ConversationOpen;
  const { data } = await change({
    client,
    body: { conversationSlugId },
    throwOnError: true,
  });
  return data;
}
