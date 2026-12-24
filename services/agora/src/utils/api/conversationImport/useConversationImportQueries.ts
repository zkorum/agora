import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { MAX_CONVERSATION_IMPORT_DURATION_MS } from "src/shared/shared";
import type {
  GetActiveImportResponse,
  GetConversationImportStatusResponse,
} from "src/shared/types/dto";
import {
  useViewerQueryScope,
  type ViewerQueryScope,
} from "src/utils/query/viewerScope";
import { computed, type MaybeRefOrGetter, toValue } from "vue";

import { axiosInstance } from "../client";
import { useBackendPostApi } from "../post/post";

const IMPORT_STATUS_POLL_INTERVAL_MS = 2000;
const ACTIVE_IMPORT_POLL_INTERVAL_MS = 3000;

type ActiveImport =
  | GetActiveImportResponse
  | {
      hasActiveImport: true;
      importSlugId: string;
      acceptedAt: number;
    };

function isTerminal(status: GetConversationImportStatusResponse | undefined) {
  return status?.status === "completed" || status?.status === "failed";
}

function useImportStatusOptions() {
  const { getConversationImportStatus } = useBackendPostApi();
  const client = useQueryClient();
  return ({ slug, viewer }: { slug: string; viewer: ViewerQueryScope }) => {
    const queryKey = ["importStatus", slug, viewer] as const;
    return {
      queryKey,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const cached =
          client.getQueryData<GetConversationImportStatusResponse>(queryKey);
        if (cached && isTerminal(cached)) return cached;
        const status = await getConversationImportStatus(slug);
        if (!signal.aborted && isTerminal(status)) {
          client.setQueryData<ActiveImport>(
            ["activeImport", viewer],
            (active) =>
              active?.hasActiveImport && active.importSlugId === slug
                ? { hasActiveImport: false }
                : undefined
          );
        }
        return status;
      },
      staleTime: 0,
      retry: false,
    };
  };
}

function is404Error(error: unknown): boolean {
  return axiosInstance.isAxiosError(error) && error.response?.status === 404;
}

export function useImportStatusQuery({
  importSlugId,
  enabled = true,
}: {
  importSlugId: MaybeRefOrGetter<string>;
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const viewer = useViewerQueryScope();
  const statusOptions = useImportStatusOptions();

  return useQuery(() => ({
    ...statusOptions({ slug: toValue(importSlugId), viewer: viewer.value }),
    enabled: toValue(enabled) && toValue(importSlugId).length > 0,
    refetchInterval: ({ state }) =>
      is404Error(state.error) || state.data?.status === "processing"
        ? IMPORT_STATUS_POLL_INTERVAL_MS
        : false,
  }));
}

export function useActiveImportQuery({
  enabled = true,
}: {
  enabled?: MaybeRefOrGetter<boolean>;
} = {}) {
  const { getActiveImport } = useBackendPostApi();
  const viewer = useViewerQueryScope();
  const client = useQueryClient();
  const statusOptions = useImportStatusOptions();

  function hasTerminalStatus({
    importSlugId,
    scope,
  }: {
    importSlugId: string;
    scope: ViewerQueryScope;
  }) {
    const { queryKey } = statusOptions({ slug: importSlugId, viewer: scope });
    return isTerminal(
      client.getQueryData<GetConversationImportStatusResponse>(queryKey)
    );
  }

  const activeImportQuery = useQuery({
    queryKey: computed(() => ["activeImport", viewer.value] as const),
    queryFn: async ({ queryKey }): Promise<ActiveImport> => {
      const scope = queryKey[1];
      const previous = client.getQueryData<ActiveImport>(queryKey);
      if (
        previous?.hasActiveImport &&
        "acceptedAt" in previous &&
        Date.now() - previous.acceptedAt < MAX_CONVERSATION_IMPORT_DURATION_MS
      ) {
        const status = await client.fetchQuery(
          statusOptions({ slug: previous.importSlugId, viewer: scope })
        );
        return isTerminal(status) ? { hasActiveImport: false } : previous;
      }
      const active = await getActiveImport();
      if (
        active.hasActiveImport &&
        hasTerminalStatus({ importSlugId: active.importSlugId, scope })
      ) {
        return { hasActiveImport: false };
      }
      return active;
    },
    enabled: computed(() => toValue(enabled)),
    gcTime: MAX_CONVERSATION_IMPORT_DURATION_MS,
    staleTime: 0,
    refetchInterval: (query) => {
      return query.state.data?.hasActiveImport
        ? ACTIVE_IMPORT_POLL_INTERVAL_MS
        : false;
    },
    retry: false,
  });

  function recordAcceptedImport(importSlugId: string) {
    if (hasTerminalStatus({ importSlugId, scope: viewer.value })) return;
    const queryKey = ["activeImport", viewer.value];
    void client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<ActiveImport>(queryKey, {
      hasActiveImport: true,
      importSlugId,
      acceptedAt: Date.now(),
    });
  }
  return { activeImportQuery, recordAcceptedImport };
}
