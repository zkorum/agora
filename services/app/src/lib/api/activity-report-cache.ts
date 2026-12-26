import type {
  InfiniteData,
  Query,
  QueryClient,
  QueryFilters,
} from "@tanstack/svelte-query";

import { activitySurveyReportKey } from "./activity-survey-report.js";
import { ApiRequestError } from "./api-request-error.js";
import { comparisonReportKey } from "./comparison-report.js";
import { refreshDraftOverview } from "./draft-cache.js";
import {
  ownGatheringResponseKey,
  publicGatheringFormatKey,
  publicGatheringResponsesKey,
} from "./gathering-participant-read.js";
import type { PostApiV1ProjectManagementOverviewResponse } from "./generated/types.gen.js";
import { linkedOpinionKey } from "./linked-opinion.js";
import { mappingLabelsKey, mappingReportKey } from "./mapping-report.js";
import { projectManagementListKey } from "./project-management-cache.js";
import { projectManagementOverviewKey } from "./project-management-overview.js";
import { managedGatheringResponsesKey } from "./published-gathering.js";
import { qvResultsKey } from "./published-qv.js";
import type { VisibilityMethod } from "./results-visibility.js";

// A spoken-language change can switch the default variant without changing
// the URL locale. Keep the current list mounted while refreshing its text.
export function refreshReaderLanguages({
  cache,
  userId,
}: {
  cache: QueryClient;
  userId: string;
}) {
  return refreshLiveReportQueries({
    cache,
    filters: {
      predicate: ({ meta, queryKey: [key, first, second, third] }) => {
        if (key === "branded-conversation-page") return third === userId;
        if (
          key === "participant-project-page" ||
          key === "conversation-page" ||
          key === "participation-survey" ||
          key === "comparison-ballot" ||
          key === "mapping-next-opinion" ||
          key === "mapping-opinion-page"
        )
          return second === userId;
        if (
          key === "qv-ballot" ||
          key === linkedOpinionKey ||
          key === projectManagementListKey ||
          key === "moderation-feed" ||
          key === "contribution-submissions"
        )
          return first === userId;
        return (
          meta?.privateResultsUserId === userId &&
          (key === publicGatheringFormatKey ||
            key === publicGatheringResponsesKey ||
            key === managedGatheringResponsesKey ||
            key === activitySurveyReportKey ||
            key === projectManagementOverviewKey ||
            key === mappingReportKey ||
            key === comparisonReportKey ||
            key === qvResultsKey)
        );
      },
    },
  });
}

// Manual refresh joins existing reads, including the ballot and report observers
// that share a query. Leave inactive tabs, other readers and drafts alone.
export function refreshConversationView({
  cache,
  conversationSlugId,
  audience,
}: {
  cache: QueryClient;
  conversationSlugId: string;
  audience: "participant" | "management";
}) {
  return cache.refetchQueries(
    {
      type: "active",
      predicate: ({ meta, queryKey: [key, first, second, section] }) => {
        if (audience === "management")
          return (
            meta?.managedConversationSlugId === conversationSlugId ||
            (key === "moderation-feed" &&
              second === conversationSlugId &&
              section === "pending-count")
          );
        if (meta?.participantMethodReportSlugId === conversationSlugId)
          return true;
        switch (key) {
          case activitySurveyReportKey:
            return first === conversationSlugId && second === "participant";
          case "conversation-page":
          case "participation-survey":
          case "mapping-stats":
          case "mapping-votes":
          case "mapping-next-opinion":
          case "mapping-withdrawal":
          case "comparison-ballot":
          case "comparisons-withdrawal":
            return first === conversationSlugId;
          case "branded-conversation-page":
          case "contribution-submissions":
          case "gathering-review":
          case ownGatheringResponseKey:
          case "qv-ballot":
          case "qv-withdrawal":
            return second === conversationSlugId;
          default:
            return false;
        }
      },
    },
    { cancelRefetch: false },
  );
}

export function refreshConversationPages({
  cache,
  conversationSlugIds,
  throwOnError,
}: {
  cache: QueryClient;
  conversationSlugIds: readonly string[];
  throwOnError?: boolean;
}) {
  const slugs = new Set(conversationSlugIds);
  return refreshLiveReportQueries({
    cache,
    throwOnError,
    filters: {
      predicate: ({ queryKey: [key, first, second] }) => {
        if (key === "branded-conversation-page")
          return typeof second === "string" && slugs.has(second);
        return (
          key === "conversation-page" &&
          typeof first === "string" &&
          slugs.has(first)
        );
      },
    },
  });
}

export function refreshAfterSourceClose({
  cache,
  userId,
  projectSlugId,
  source,
}: {
  cache: QueryClient;
  userId: string;
  projectSlugId: string;
  source: { id: string; conversationType: "polis" | "gathering" };
}) {
  refreshAfterActivityLifecycle({
    cache,
    userId,
    projectSlugId,
    conversationSlugId: source.id,
    method: source.conversationType === "polis" ? "mapping" : "gathering",
    isClosed: undefined,
  });
  void cache.invalidateQueries({
    predicate: ({ meta, queryKey }) =>
      queryKey[0] !== managedGatheringResponsesKey &&
      meta?.privateResultsUserId === userId &&
      meta.managedConversationSlugId === source.id,
  });
}

export function refreshAfterActivityLifecycle({
  cache,
  userId,
  projectSlugId,
  conversationSlugId,
  method,
  isClosed,
}: {
  cache: QueryClient;
  userId: string;
  projectSlugId: string;
  conversationSlugId: string;
  method: VisibilityMethod;
  isClosed: boolean | undefined;
}) {
  if (method === "gathering") {
    void cache.invalidateQueries({
      queryKey: [managedGatheringResponsesKey, userId, conversationSlugId],
    });
  }
  const project = {
    queryKey: [projectManagementOverviewKey, userId, projectSlugId],
  };
  void cache.cancelQueries(project);
  if (isClosed !== undefined)
    cache.setQueriesData<
      InfiniteData<PostApiV1ProjectManagementOverviewResponse>
    >(
      project,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            conversations: page.conversations.map((row) =>
              row.status !== "draft" &&
              row.conversationSlugId === conversationSlugId
                ? { ...row, status: isClosed ? "closed" : "open" }
                : row,
            ),
          })),
        },
    );
  refreshDraftOverview({ cache, userId, projectSlugId });
  void refreshConversationPages({
    cache,
    conversationSlugIds: [conversationSlugId],
  });
  void refreshActivityReports({
    cache,
    conversationSlugId,
    method,
    mode: isClosed === false ? "reset" : "invalidate",
  });
}

export function refreshActivityReports({
  cache,
  conversationSlugId,
  method,
  mode,
}: {
  cache: QueryClient;
  conversationSlugId: string;
  method: VisibilityMethod;
  mode: "invalidate" | "reset";
}) {
  const filters = {
    predicate: ({ meta, queryKey: [key, scope, target] }) => {
      if (
        method === "mapping" &&
        meta?.participantMethodReportSlugId === conversationSlugId
      )
        return true;
      if (key === activitySurveyReportKey) return scope === conversationSlugId;
      if (method === "qv")
        return key === qvResultsKey && target === conversationSlugId;
      if (method === "gathering" && key === ownGatheringResponseKey)
        return target === conversationSlugId;
      if (scope !== conversationSlugId) return false;
      if (method === "comparisons") return key === comparisonReportKey;
      if (method === "mapping") return key === mappingReportKey;
      return (
        key === publicGatheringFormatKey || key === publicGatheringResponsesKey
      );
    },
  } satisfies QueryFilters;
  // Reset cancels in-flight reads and drops previously allowed results before refetching.
  return mode === "reset"
    ? cache.resetQueries(filters)
    : cache.invalidateQueries(filters);
}

export interface ReportInvalidation {
  conversationSlugId: string;
  reason: "visibility" | "mapping" | "comparisons" | "gap";
}

function pendingRetry({ state }: Query) {
  const retrying = state.fetchStatus !== "idle";
  const error = retrying ? state.fetchFailureReason : state.error;
  if (
    !(error instanceof ApiRequestError) ||
    error.failure.kind !== "http" ||
    (error.failure.status !== 429 && error.failure.status !== 503)
  )
    return;
  const value = error.failure.retryAfter;
  if (!value) return;
  const errorUpdatedAt = error.receivedAt;
  const deadline = /^\d+$/.test(value)
    ? errorUpdatedAt + Number(value) * 1000
    : Date.parse(value);
  if (Date.now() < deadline) return { error, errorUpdatedAt };
}

export function resetActivityReports({
  cache,
  conversationSlugId,
  reason,
}: ReportInvalidation & { cache: QueryClient }) {
  const filters = {
    predicate: ({ meta, queryKey: [key, slug, audience] }) => {
      if (key === activitySurveyReportKey)
        return (
          slug === conversationSlugId &&
          (reason !== "visibility" || audience === "participant")
        );
      if (reason === "visibility" || reason === "gap") {
        if (meta?.participantMethodReportSlugId === conversationSlugId)
          return true;
      }
      if (slug !== conversationSlugId) return false;
      if (key === mappingReportKey || key === mappingLabelsKey)
        return reason === "mapping" || reason === "gap";
      return (
        key === comparisonReportKey &&
        (reason === "comparisons" || reason === "gap")
      );
    },
  } satisfies QueryFilters;
  for (const query of cache.getQueryCache().findAll(filters)) {
    const retry = pendingRetry(query);
    if (!retry) continue;
    query.reset();
    query.setState({ status: "error", ...retry });
  }
  return cache.resetQueries({
    predicate: (query) => filters.predicate(query) && !pendingRetry(query),
  });
}

export async function refreshLiveReportQueries({
  cache,
  filters,
  throwOnError,
}: {
  cache: QueryClient;
  filters: QueryFilters;
  throwOnError?: boolean;
}) {
  const ready = {
    ...filters,
    predicate: (query) =>
      !pendingRetry(query) && (filters.predicate?.(query) ?? true),
  } satisfies QueryFilters;
  await cache.cancelQueries(ready);
  await cache.invalidateQueries(ready, { throwOnError });
}
