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
import { mappingLabelsKey, mappingReportKey } from "./mapping-report.js";
import { projectManagementOverviewKey } from "./project-management-overview.js";
import { managedGatheringResponsesKey } from "./published-gathering.js";
import { mappingResultPreferenceKey } from "./published-mapping-setup.js";
import { qvResultsKey } from "./published-qv.js";
import type { VisibilityMethod } from "./results-visibility.js";

export function refreshAfterActivityLifecycle({
  cache,
  userId,
  projectManagementSlugId,
  conversationSlugId,
  method,
  isClosed,
}: {
  cache: QueryClient;
  userId: string;
  projectManagementSlugId: string;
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
    queryKey: [projectManagementOverviewKey, userId, projectManagementSlugId],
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
  refreshDraftOverview({ cache, userId, projectManagementSlugId });
  void cache.invalidateQueries({
    queryKey: ["conversation-page", conversationSlugId],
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
      if (reason === "visibility" || reason === "gap") {
        if (meta?.participantMethodReportSlugId === conversationSlugId)
          return true;
        if (key === activitySurveyReportKey)
          return slug === conversationSlugId && audience === "participant";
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
}: {
  cache: QueryClient;
  filters: QueryFilters;
}) {
  // An initial read may already be in flight and predate the wakeup.
  await cache.cancelQueries(filters);
  await cache.invalidateQueries(filters);
}
