import type { QueryClient } from "@tanstack/vue-query";
import type { SSEEventDataByType } from "src/shared/types/sse";
import type { DisplayedOpinionItem } from "src/shared/types/zod";
import { parseRealtimeCursor } from "src/shared/utils/realtimeCursor";
import {
  mapCachedOpinions,
  type OpinionCache,
} from "src/utils/api/comment/opinionCache";
import { applyOpinionVoteCountUpdate } from "src/utils/api/comment/opinionVoteCountUpdate";

type OpinionVoteCountsUpdate = Pick<
  SSEEventDataByType["opinion_vote_counts_updated"],
  "conversationSlugId" | "opinionVoteCounts"
>;

type Counts = OpinionVoteCountsUpdate["opinionVoteCounts"][number];

export function createLiveOpinionCounts({
  queryClient,
  viewer,
  refreshPermissions,
}: {
  queryClient: QueryClient;
  viewer: () => string | undefined;
  refreshPermissions: (input: {
    conversationSlugId: string;
    opinionSlugIds: string[];
    userId: string;
  }) => void;
}) {
  const cache = queryClient.getQueryCache();
  const duringRead = new WeakMap<object, Map<string, Counts>>();

  function apply({
    queryKey,
    counts,
  }: {
    queryKey: readonly unknown[];
    counts: Map<string, Counts>;
  }) {
    const userId = viewer();
    const permissions = new Set<string>();
    const update = (opinion: DisplayedOpinionItem) => {
      const current = counts.get(opinion.opinionSlugId);
      if (!current) return opinion;
      const result = applyOpinionVoteCountUpdate({ opinion, counts: current });
      if (result.needsPermissionRefresh) permissions.add(opinion.opinionSlugId);
      return result.opinion;
    };
    const target = queryKey[0] === "opinionTarget";
    const conversationSlugId = target ? queryKey.at(-1) : queryKey[1];
    if (
      typeof conversationSlugId !== "string" ||
      queryKey[target ? 2 : 3] !== userId
    )
      return;
    if (target)
      queryClient.setQueryData<DisplayedOpinionItem>(
        queryKey,
        (opinion) => opinion && update(opinion)
      );
    else
      queryClient.setQueryData<OpinionCache>(queryKey, (cache) =>
        mapCachedOpinions({ cache, mapOpinion: update })
      );
    if (permissions.size && userId !== undefined)
      refreshPermissions({
        conversationSlugId,
        userId,
        opinionSlugIds: [...permissions],
      });
  }

  const dispose = cache.subscribe((event) => {
    const counts = duringRead.get(event.query);
    if (!counts || event.type !== "updated") return;
    const { action, query } = event;
    if (action.type === "success" && !action.manual) {
      duringRead.delete(query);
      apply({ queryKey: query.queryKey, counts });
    } else if (action.type === "fetch" || query.state.fetchStatus === "idle")
      duringRead.delete(query);
  });

  function publish({
    conversationSlugId,
    opinionVoteCounts,
  }: OpinionVoteCountsUpdate) {
    if (!opinionVoteCounts.length) return;
    const counts = new Map(
      opinionVoteCounts.map((item) => [item.opinionSlugId, item])
    );
    const userId = viewer();
    for (const query of cache.findAll({
      predicate: ({ queryKey: key }) =>
        (key[0] === "comments" &&
          key[1] === conversationSlugId &&
          key[3] === userId) ||
        (key[0] === "opinionTarget" &&
          key.at(-1) === conversationSlugId &&
          key[2] === userId &&
          typeof key[1] === "string" &&
          counts.has(key[1])),
    })) {
      if (query.state.fetchStatus === "fetching") {
        const pending = duringRead.get(query) ?? new Map<string, Counts>();
        for (const [slug, value] of counts) pending.set(slug, value);
        duringRead.set(query, pending);
      }
      apply({ queryKey: query.queryKey, counts });
    }
  }
  return { publish, dispose };
}

export function createOpinionVoteCountsTracker() {
  const latestDeliveryByOpinion = new Map<string, number>();
  let trackedConversation: string | undefined;

  return {
    clear(): void {
      latestDeliveryByOpinion.clear();
      trackedConversation = undefined;
    },
    retain({
      data,
      eventId,
    }: {
      data: OpinionVoteCountsUpdate;
      eventId: string | null;
    }): OpinionVoteCountsUpdate {
      if (trackedConversation !== data.conversationSlugId) {
        latestDeliveryByOpinion.clear();
        trackedConversation = data.conversationSlugId;
      }
      const deliveryId = parseRealtimeCursor(eventId);
      if (deliveryId === undefined) return data;
      return {
        ...data,
        // Partial updates must be ordered per statement, not per conversation.
        opinionVoteCounts: data.opinionVoteCounts.filter((counts) => {
          const previous = latestDeliveryByOpinion.get(counts.opinionSlugId);
          if (previous !== undefined && previous >= deliveryId) return false;
          latestDeliveryByOpinion.set(counts.opinionSlugId, deliveryId);
          return true;
        }),
      };
    },
  };
}
