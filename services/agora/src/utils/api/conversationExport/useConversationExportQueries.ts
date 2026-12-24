import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type {
  GetConversationExportHistoryResponse,
  GetConversationExportStatusResponse,
} from "src/shared/types/dto";
import { useViewerQueryScope } from "src/utils/query/viewerScope";
import { computed, type MaybeRefOrGetter, toValue } from "vue";

import { axiosInstance } from "../client";
import { useBackendConversationExportApi } from "./conversationExport";

const EXPORT_STATUS_POLL_INTERVAL_MS = 2000;

export function useExportHistoryQuery({
  conversationSlugId,
  enabled = true,
}: {
  conversationSlugId: MaybeRefOrGetter<string>;
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const { fetchExportHistory } = useBackendConversationExportApi();
  const viewerScope = useViewerQueryScope();
  const client = useQueryClient();

  return useQuery({
    queryKey: computed(
      () =>
        [
          "exportHistory",
          toValue(conversationSlugId),
          viewerScope.value,
        ] as const
    ),
    queryFn: async ({ queryKey: [, slug, viewer] }) => {
      const history = await fetchExportHistory(slug);
      return history.filter(
        ({ exportSlugId }) =>
          !client.getQueryData(["deletedExport", exportSlugId, viewer])
      );
    },
    enabled: computed(() => toValue(enabled)),
    staleTime: 0, // Always stale - exports can change frequently
    retry: false,
  });
}

export function useRequestExportMutation() {
  const { requestNewExport } = useBackendConversationExportApi();
  const queryClient = useQueryClient();
  const viewerScope = useViewerQueryScope();

  return useMutation({
    mutationFn: requestNewExport,
    onMutate: () => viewerScope.value,
    onSuccess: (data, variables, requester) => {
      if (data.success && data.status === "queued") {
        const status: GetConversationExportStatusResponse = {
          status: "processing",
          exportSlugId: data.exportSlugId,
          conversationSlugId: variables.conversationSlugId,
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
        };
        queryClient.setQueryData<GetConversationExportStatusResponse>(
          ["exportStatus", data.exportSlugId, requester],
          (previous) => previous ?? status
        );
      }

      // Refresh history when displayed; the submission already seeded the status page.
      void queryClient.invalidateQueries({
        queryKey: ["exportHistory", variables.conversationSlugId],
        refetchType: "none",
      });
    },
    retry: false,
  });
}

export function useDeleteExportMutation() {
  const { deleteExport } = useBackendConversationExportApi();
  const queryClient = useQueryClient();
  const viewerScope = useViewerQueryScope();

  return useMutation({
    onMutate: () => viewerScope.value,
    mutationFn: ({
      exportSlugId,
    }: {
      exportSlugId: string;
      conversationSlugId: string;
    }) => deleteExport(exportSlugId),
    onSuccess: (_data, { conversationSlugId, exportSlugId }, requester) => {
      if (!requester || requester.userId !== viewerScope.value.userId) return;
      const queryKey = ["exportHistory", conversationSlugId, requester];
      queryClient.setQueryData(
        ["deletedExport", exportSlugId, requester],
        true
      );
      void queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData<GetConversationExportHistoryResponse>(
        queryKey,
        (history) =>
          history?.filter((item) => item.exportSlugId !== exportSlugId)
      );
      void queryClient.invalidateQueries({ queryKey, exact: true });
      queryClient.removeQueries({
        queryKey: ["exportStatus", exportSlugId, requester],
        exact: true,
      });
    },
    retry: false,
  });
}

export function useExportStatusQuery({
  exportSlugId,
  enabled = true,
}: {
  exportSlugId: MaybeRefOrGetter<string>;
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const { fetchExportStatus } = useBackendConversationExportApi();
  const viewerScope = useViewerQueryScope();

  return useQuery({
    queryKey: computed(
      () => ["exportStatus", toValue(exportSlugId), viewerScope.value] as const
    ),
    queryFn: ({ queryKey: [, slug] }) => fetchExportStatus(slug),
    enabled: computed(
      () => toValue(enabled) && toValue(exportSlugId).length > 0
    ),
    staleTime: 0, // Always stale
    refetchInterval: (query) => {
      // Status reads use the writer. A missing request is not replica lag.
      const { error } = query.state;
      if (axiosInstance.isAxiosError(error) && error.response?.status === 404)
        return false;
      return query.state.data?.status === "processing"
        ? EXPORT_STATUS_POLL_INTERVAL_MS
        : false;
    },
    retry: false,
  });
}

export function useExportReadinessQuery({
  conversationSlugId,
  enabled = true,
}: {
  conversationSlugId: MaybeRefOrGetter<string>;
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const { fetchExportReadiness } = useBackendConversationExportApi();
  const viewerScope = useViewerQueryScope();

  return useQuery({
    queryKey: computed(
      () =>
        [
          "exportReadiness",
          toValue(conversationSlugId),
          viewerScope.value,
        ] as const
    ),
    queryFn: ({ queryKey: [, slug] }) => fetchExportReadiness(slug),
    enabled: computed(() => toValue(enabled)),
    staleTime: 0, // Always stale
    refetchInterval: (query) => {
      const readiness = query.state.data;
      if (readiness?.status === "active") return 3000;
      // The server already supplied the cooldown deadline; read again when it ends.
      if (readiness?.status === "cooldown")
        return Math.max(1000, readiness.cooldownEndsAt.getTime() - Date.now());
      return false;
    },
    retry: false,
  });
}

// Utility function to invalidate export-related queries
export function useInvalidateExportQueries() {
  const queryClient = useQueryClient();

  return {
    invalidateExportHistory: (conversationSlugId: string) => {
      void queryClient.invalidateQueries({
        queryKey: ["exportHistory", conversationSlugId],
      });
    },
    invalidateExportStatus: (exportSlugId: string) => {
      void queryClient.invalidateQueries({
        queryKey: ["exportStatus", exportSlugId],
      });
    },
    invalidateExportReadiness: (conversationSlugId: string) => {
      void queryClient.invalidateQueries({
        queryKey: ["exportReadiness", conversationSlugId],
      });
    },
  };
}
