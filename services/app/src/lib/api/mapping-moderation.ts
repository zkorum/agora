import type { QueryClient } from "@tanstack/svelte-query";

import { refreshActivityReports } from "./activity-report-cache.js";
import { hasHttpStatus, isUncertainWrite } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationManagementMappingModerationChange,
  postApiV1ConversationManagementMappingModerationStatus,
} from "./generated/sdk.gen.js";
import type { PostApiV1ConversationManagementMappingModerationChangeData } from "./generated/types.gen.js";

interface Scope {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}
type ChangeRequest =
  PostApiV1ConversationManagementMappingModerationChangeData["body"];
export type StatementActionResult =
  boolean | { check: () => Promise<StatementActionResult> };

function isDenied(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

export async function changeMappingModeration({
  scope,
  cache,
  body,
  isMounted,
}: {
  scope: Scope;
  cache: QueryClient;
  body: ChangeRequest;
  isMounted: () => boolean;
}): Promise<StatementActionResult> {
  const { client: signedClient, getUserId, onSessionError } = scope;
  const userId = getUserId();
  if (!signedClient || !userId) return false;
  const client = signedClient;
  const { conversationSlugId, opinionSlugId } = body;
  const current = () => isMounted() && getUserId() === userId;
  function refresh() {
    void cache.invalidateQueries({
      queryKey: ["moderation-feed", userId, conversationSlugId],
    });
    void refreshActivityReports({
      cache,
      conversationSlugId,
      method: "mapping",
      mode: "invalidate",
    });
  }
  async function check(): Promise<StatementActionResult> {
    if (!current()) return false;
    try {
      const { data } =
        await postApiV1ConversationManagementMappingModerationStatus({
          client,
          body: { conversationSlugId, opinionSlugId },
          throwOnError: true,
        });
      if (!current()) return false;
      refresh();
      return body.action === "undo"
        ? data.status === "unmoderated"
        : data.status === "moderated" &&
            data.action === "move" &&
            data.reason === body.reason &&
            data.explanation === body.explanation;
    } catch (error) {
      if (!current()) return false;
      onSessionError(error);
      if (isDenied(error)) {
        refresh();
        return false;
      }
      return { check };
    }
  }
  try {
    await postApiV1ConversationManagementMappingModerationChange({
      client,
      body,
      throwOnError: true,
    });
    if (!current()) return false;
    refresh();
    return true;
  } catch (error) {
    if (!current()) return false;
    onSessionError(error);
    if (isUncertainWrite(error)) return await check();
    refresh();
    return false;
  }
}
