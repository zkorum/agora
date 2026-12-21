import type { QueryClient } from "@tanstack/vue-query";

export async function refreshClosedAnalysisSelection({
  queryClient,
  conversationSlugId,
  includeLatest = true,
  closingCheckpointIds = [],
}: {
  queryClient: QueryClient;
  conversationSlugId: string;
  includeLatest?: boolean;
  closingCheckpointIds?: readonly number[] | "all";
}): Promise<void> {
  const matchesCheckpoint = (checkpoint: unknown) =>
    checkpoint === undefined
      ? includeLatest
      : typeof checkpoint === "number" &&
        (closingCheckpointIds === "all" ||
          closingCheckpointIds.includes(checkpoint));
  const manifests = {
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
      queryKey[0] === "analysisFrameManifest" &&
      queryKey[1] === conversationSlugId &&
      matchesCheckpoint(queryKey[3]),
  };
  const sections = {
    predicate: ({ queryKey: [family, slug, , checkpoint] }) => {
      if (slug !== conversationSlugId) return false;
      switch (family) {
        case "analysisCheckpoints":
          return (
            closingCheckpointIds === "all" || closingCheckpointIds.length > 0
          );
        case "ranking-stats-checkpoints":
          return closingCheckpointIds === "all";
        case "commentStats":
        case "conversation":
          return includeLatest;
        case "analysis":
        case "survey-results-aggregated":
          return matchesCheckpoint(checkpoint);
        default:
          return false;
      }
    },
  } satisfies Parameters<QueryClient["invalidateQueries"]>[0];
  await Promise.all([
    queryClient.cancelQueries(manifests),
    queryClient.cancelQueries(sections),
  ]);
  await queryClient.invalidateQueries({
    ...manifests,
    refetchType: "none",
  });
  await queryClient.invalidateQueries(sections);
}
