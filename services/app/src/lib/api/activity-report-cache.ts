import type {
  InfiniteData,
  QueryClient,
  QueryFilters,
} from "@tanstack/svelte-query";

import { activitySurveyReportKey } from "./activity-survey-report.js";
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
import { mappingResultPreferenceKey } from "./published-mapping-setup.js";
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
  isClosed: boolean;
}) {
  if (method === "mapping" || method === "gathering") {
    void cache.invalidateQueries({
      queryKey: [
        method === "mapping"
          ? mappingResultPreferenceKey
          : managedGatheringResponsesKey,
        userId,
        conversationSlugId,
      ],
    });
  }
  const project = {
    queryKey: [projectManagementOverviewKey, userId, projectSlugId],
  };
  // Keep the confirmed status visible on Back even if the overview refresh fails.
  void cache.cancelQueries(project);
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
    mode: isClosed ? "invalidate" : "reset",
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

// Inactive reports can be rendered again before their next read succeeds.
// Retire invalid source text across readers, locales and checkpoints, even
// when only the ballot is mounted. A replay gap may also hide a revocation.
export function resetActivityReports({
  cache,
  conversationSlugId,
  reason,
}: ReportInvalidation & { cache: QueryClient }) {
  return cache.resetQueries({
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
  await cache.cancelQueries(filters);
  await cache.invalidateQueries(filters, { throwOnError });
}
