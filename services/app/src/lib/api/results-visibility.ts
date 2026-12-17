import { queryOptions, skipToken } from "@tanstack/svelte-query";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementComparisonsResultsVisibilityGet,
  postApiV1ConversationManagementComparisonsResultsVisibilitySave,
  postApiV1ConversationManagementGatheringResultsVisibilityGet,
  postApiV1ConversationManagementGatheringResultsVisibilitySave,
  postApiV1ConversationManagementMappingResultsVisibilityGet,
  postApiV1ConversationManagementMappingResultsVisibilitySave,
  postApiV1ConversationManagementQvResultsVisibilityGet,
  postApiV1ConversationManagementQvResultsVisibilitySave,
} from "./generated/sdk.gen.js";
import type { PostApiV1ConversationManagementGatheringResultsVisibilitySaveData } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

type VisibilitySave =
  PostApiV1ConversationManagementGatheringResultsVisibilitySaveData["body"];
export type ResultsVisibility = VisibilitySave["visibility"];
export type VisibilityMethod = "comparisons" | "gathering" | "mapping" | "qv";

type VisibilitySetting =
  { kind: "standalone"; visibility: ResultsVisibility } | { kind: "linked" };

const readVisibility = {
  comparisons: postApiV1ConversationManagementComparisonsResultsVisibilityGet,
  gathering: postApiV1ConversationManagementGatheringResultsVisibilityGet,
  mapping: postApiV1ConversationManagementMappingResultsVisibilityGet,
  qv: postApiV1ConversationManagementQvResultsVisibilityGet,
};

export function resultsVisibilityOptions({
  method,
  client,
  getUserId,
  conversationSlugId,
  onSessionError,
}: {
  method: VisibilityMethod;
  client: Client | undefined;
  getUserId: () => string | undefined;
  conversationSlugId: string;
  onSessionError: (error: unknown) => void;
}) {
  const userId = getUserId();
  return queryOptions({
    meta: {
      privateResultsUserId: userId,
      managedConversationSlugId: conversationSlugId,
    },
    queryKey: ["results-visibility", method, userId, conversationSlugId],
    queryFn:
      client && userId
        ? async ({ signal }): Promise<VisibilitySetting> => {
            try {
              const { data } = await readVisibility[method]({
                client,
                signal,
                body: { conversationSlugId },
                throwOnError: true,
              });
              throwIfAborted(signal);
              if (userId !== getUserId()) throw new SessionChangedError();
              return "kind" in data ? data : { kind: "standalone", ...data };
            } catch (error) {
              if (!signal.aborted && userId === getUserId())
                onSessionError(error);
              throw error;
            }
          }
        : skipToken,
    ...safeReadRetry,
  });
}

export async function saveResultsVisibility({
  method,
  client,
  body,
}: {
  method: VisibilityMethod;
  client: Client;
  body: VisibilitySave;
}): Promise<VisibilitySetting> {
  if (method === "qv") {
    const { conversationSlugId, expected, visibility } = body;
    if (expected === "everyone" || visibility === "everyone")
      throw new Error("QV tallies are only available after closing");
    const { data } =
      await postApiV1ConversationManagementQvResultsVisibilitySave({
        client,
        body: { conversationSlugId, expected, visibility },
        throwOnError: true,
      });
    return { kind: "standalone", ...data };
  }
  const write = {
    comparisons:
      postApiV1ConversationManagementComparisonsResultsVisibilitySave,
    gathering: postApiV1ConversationManagementGatheringResultsVisibilitySave,
    mapping: postApiV1ConversationManagementMappingResultsVisibilitySave,
  }[method];
  const { data } = await write({ client, body, throwOnError: true });
  return "kind" in data ? data : { kind: "standalone", ...data };
}
