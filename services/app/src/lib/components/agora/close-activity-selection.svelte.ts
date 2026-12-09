import { replaceEqualDeep } from "@tanstack/svelte-query";
import { SvelteSet } from "svelte/reactivity";

import type { ChangeSummaryRow } from "$components/agora/edit-review.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import {
  pluralVotingMappingIds,
  type RankingConfig,
  rawRankingConfig,
} from "$logic/agora/plural-voting.js";

export interface ActivityChangeReviewRequest {
  rows: readonly ChangeSummaryRow[];
  sources: readonly LinkedConversationSource[];
}

export interface ActivityChangeReviewHandle {
  choose: (
    request: ActivityChangeReviewRequest,
  ) => Promise<string[] | undefined>;
}

export function participationRankingConfig(
  participation: ConversationEditorSettings["participation"] | undefined,
) {
  return participation?.kind === "prioritizing" && participation.method === "qv"
    ? participation.rankingConfig
    : undefined;
}

export function openPluralVotingMappings({
  config,
  linkedSourceId,
  sources,
}: {
  config: RankingConfig | undefined;
  linkedSourceId?: string;
  sources: readonly LinkedConversationSource[];
}) {
  const ids = new SvelteSet(pluralVotingMappingIds({ config, linkedSourceId }));
  if (!ids.size) return [];
  return sources.filter(
    (source) =>
      source.status === "open" &&
      source.conversationType === "polis" &&
      ids.has(source.id.toLowerCase()),
  );
}

export function changedPluralVotingMappings({
  previous,
  next,
  linkedSourceId,
  sources,
}: {
  previous: RankingConfig | undefined;
  next: RankingConfig | undefined;
  linkedSourceId?: string;
  sources: readonly LinkedConversationSource[];
}) {
  const before = previous ?? rawRankingConfig();
  if (replaceEqualDeep(before, next ?? rawRankingConfig()) === before)
    return [];
  return openPluralVotingMappings({ config: next, linkedSourceId, sources });
}

export function createCloseActivitySelection() {
  let opening = $state.raw<readonly string[]>([]);
  let selected = $state.raw<readonly string[]>([]);
  return {
    reset(ids: readonly string[]) {
      opening = ids;
      selected = ids;
    },
    get dirty() {
      return (
        selected.length !== opening.length ||
        selected.some((id) => !opening.includes(id))
      );
    },
    includes(id: string) {
      return selected.includes(id);
    },
    set({ id, checked }: { id: string; checked: boolean }) {
      selected = selected.filter((item) => item !== id);
      if (checked) selected = [...selected, id];
    },
    ids(sources: readonly Pick<LinkedConversationSource, "id">[]) {
      return sources.map(({ id }) => id).filter((id) => selected.includes(id));
    },
  };
}
