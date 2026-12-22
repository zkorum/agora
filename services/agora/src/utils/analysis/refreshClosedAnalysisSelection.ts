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
  const frameReads = {
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
      if (queryKey[1] !== conversationSlugId) return false;
      if (queryKey[0] === "analysisFrameManifest")
        return matchesCheckpoint(queryKey[3]);
      return (
        closingCheckpointIds === "all" &&
        (queryKey[0] === "analysisFrameContent" ||
          queryKey[0] === "analysisFrameGroupLabels")
      );
    },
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
    queryClient.cancelQueries(frameReads),
    queryClient.cancelQueries(sections),
  ]);
  await queryClient.invalidateQueries({
    ...frameReads,
    refetchType: "none",
  });
  await queryClient.invalidateQueries(sections);
}
