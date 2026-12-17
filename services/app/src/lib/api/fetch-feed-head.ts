import type { Client } from "./generated/client/index.js";
import { postApiV1ConversationFeedHead } from "./generated/sdk.gen.js";
import type { PostApiV1ConversationFeedHeadData } from "./generated/types.gen.js";

export async function fetchFeedHead({
  client,
  sortAlgorithm,
  signal,
}: {
  client: Client;
  sortAlgorithm: PostApiV1ConversationFeedHeadData["body"]["sortAlgorithm"];
  signal?: AbortSignal;
}) {
  const { data } = await postApiV1ConversationFeedHead({
    client,
    body: { sortAlgorithm },
    signal,
    throwOnError: true,
  });
  return data;
}
