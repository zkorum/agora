import type { QueryClient } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus, isUncertainWrite } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import { refreshDraftOverview } from "./draft-cache.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementConversationOrderRead,
  postApiV1ProjectManagementConversationOrderSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementConversationOrderReadResponse,
  PostApiV1ProjectManagementConversationOrderSaveData,
} from "./generated/types.gen.js";
import { projectConversationOrderKey } from "./project-management-cache.js";
import { clearUnavailableProjectSettings } from "./project-management-settings.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ProjectConversationOrderResponse =
  PostApiV1ProjectManagementConversationOrderReadResponse;
export type ConversationOrderSaveResult =
  "saved" | "conflict" | "invalid" | "uncertain" | "unavailable" | "failed";

type ActivityReference =
  PostApiV1ProjectManagementConversationOrderSaveData["body"]["activities"][number];

// Keep the same row key through publication. Saves still use the current
// reference from the reviewed snapshot, never the former draft address.
export function orderActivityId(
  activity: NonNullable<
    ProjectConversationOrderResponse["conversations"][number]["source"]
  >,
) {
  if (activity.kind === "draft") return `draft:${activity.draftSlugId}`;
  return activity.publishedFromDraftSlugId
    ? `draft:${activity.publishedFromDraftSlugId}`
    : `published:${activity.conversationSlugId}`;
}

export function createProjectConversationOrderActions({
  cache,
  getScope,
  isCurrent,
  reportSessionError,
}: {
  cache: QueryClient;
  getScope: () => {
    userId: string;
    projectManagementSlugId: string;
    locale: Locale;
    client: Client | undefined;
  };
  isCurrent: (userId: string) => boolean;
  reportSessionError: (error: unknown) => void;
}) {
  function operationScope() {
    const scope = getScope();
    const { userId, projectManagementSlugId, locale } = scope;
    const headers = apiLanguageHeaders(locale);
    return {
      ...scope,
      headers,
      queryKey: [
        projectConversationOrderKey,
        userId,
        projectManagementSlugId,
        headers["Accept-Language"],
      ],
    };
  }

  function reportFailure(
    error: unknown,
    scope: ReturnType<typeof operationScope>,
  ) {
    reportSessionError(error);
    if (!hasHttpStatus(error, [401, 403, 404])) return false;
    const { userId, projectManagementSlugId } = scope;
    clearUnavailableProjectSettings({ cache, userId, projectManagementSlugId });
    return true;
  }

  function getCachedOrder() {
    const { userId, queryKey } = operationScope();
    return isCurrent(userId)
      ? cache.getQueryData<ProjectConversationOrderResponse>(queryKey)
      : undefined;
  }

  async function loadOrder() {
    const scope = operationScope();
    const { client, headers, projectManagementSlugId, queryKey, userId } =
      scope;
    if (!client || !isCurrent(userId)) return;
    const previous =
      cache.getQueryData<ProjectConversationOrderResponse>(queryKey);
    try {
      const data = await cache.query({
        queryKey,
        meta: { privateResultsUserId: userId },
        staleTime: 0,
        ...safeReadRetry,
        queryFn: async ({ signal }) => {
          const { data } =
            await postApiV1ProjectManagementConversationOrderRead({
              client,
              headers,
              body: { projectManagementSlugId },
              signal,
              throwOnError: true,
            });
          if (!isCurrent(userId)) throw new SessionChangedError();
          return data;
        },
      });
      if (!isCurrent(userId)) return;
      if (previous?.revision !== data.revision) {
        refreshDraftOverview({ cache, userId, projectManagementSlugId });
      }
      return data;
    } catch (error) {
      if (!isCurrent(userId) || reportFailure(error, scope)) return;
      throw error;
    }
  }

  async function saveOrder({
    expectedRevision,
    ids,
  }: {
    expectedRevision: number;
    ids: string[];
  }): Promise<ConversationOrderSaveResult> {
    const scope = operationScope();
    const { client, headers, projectManagementSlugId, queryKey, userId } =
      scope;
    if (!client || !isCurrent(userId)) return "unavailable";
    // Resolve only against the reviewed snapshot. A cache eviction or a newer
    // read requires reconciliation, never a partial save or a guessed kind.
    const snapshot = getCachedOrder();
    if (snapshot?.revision !== expectedRevision) return "conflict";
    const byId = new Map(
      snapshot.conversations.map((activity) => [
        orderActivityId(activity),
        activity,
      ]),
    );
    const activities: ActivityReference[] = [];
    for (const id of ids) {
      const activity = byId.get(id);
      if (!activity) return "invalid";
      activities.push(
        activity.kind === "draft"
          ? { kind: "draft", draftSlugId: activity.draftSlugId }
          : {
              kind: "published",
              conversationSlugId: activity.conversationSlugId,
            },
      );
    }
    try {
      const { data } = await postApiV1ProjectManagementConversationOrderSave({
        client,
        headers,
        body: {
          projectManagementSlugId,
          expectedRevision,
          activities,
        },
        throwOnError: true,
      });
      if (!isCurrent(userId)) return "unavailable";
      cache.setQueryData<ProjectConversationOrderResponse>(
        queryKey,
        // A denial on another screen may have cleared this order in flight.
        (previous) =>
          previous && previous.revision <= data.revision ? data : previous,
      );
      refreshDraftOverview({ cache, userId, projectManagementSlugId });
      return "saved";
    } catch (error) {
      if (!isCurrent(userId) || reportFailure(error, scope))
        return "unavailable";
      if (hasHttpStatus(error, 409)) return "conflict";
      if (hasHttpStatus(error, 400)) return "invalid";
      return isUncertainWrite(error) ? "uncertain" : "failed";
    }
  }
  return { getCachedOrder, loadOrder, saveOrder };
}
