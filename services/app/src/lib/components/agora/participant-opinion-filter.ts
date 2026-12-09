import * as m from "#lib/paraglide/messages.js";
import type { PolisVotes } from "$logic/agora/polis-analysis.js";
import { formatAmount } from "$logic/shared/format-amount.js";

export function participantOpinionFilters({
  showPersonalFilters,
  moderatedCount,
}: {
  showPersonalFilters: boolean;
  moderatedCount: number;
}) {
  return [
    {
      value: "discover",
      label: m.polis_filter_discover(),
      description: m.polis_filter_discover_help(),
    },
    {
      value: "new",
      label: m.polis_filter_new(),
      description: m.polis_filter_new_help(),
    },
    {
      value: "moderated",
      label: moderatedCount
        ? `${m.moderation_history()} (${formatAmount(moderatedCount)})`
        : m.moderation_history(),
      description: m.polis_filter_moderated_help(),
    },
    ...(showPersonalFilters
      ? ([
          {
            value: "my_votes",
            label: m.polis_filter_my_votes(),
            description: m.polis_filter_my_votes_help(),
          },
          {
            value: "my_statements",
            label: m.polis_filter_my_opinions(),
            description: m.polis_filter_my_opinions_help(),
          },
        ] as const)
      : []),
  ] as const;
}

export type ParticipantOpinionFilter = ReturnType<
  typeof participantOpinionFilters
>[number]["value"];

export function recentlyVotedOpinions<Item extends { votes?: PolisVotes }>({
  opinionsById,
  sampleVotes,
  localVotes,
}: {
  opinionsById: ReadonlyMap<string, Item>;
  sampleVotes: ReadonlyMap<string, keyof PolisVotes> | undefined;
  localVotes: ReadonlyMap<string, keyof PolisVotes>;
}): Item[] {
  const opinions: Item[] = [];
  for (const id of sampleVotes?.keys() ?? []) {
    const item = opinionsById.get(id);
    // A rewritten seed retains its ID but no longer matches the voted-on snapshot.
    if (item?.votes && !localVotes.has(id)) opinions.push(item);
  }
  for (const id of localVotes.keys()) {
    const item = opinionsById.get(id);
    if (item) opinions.push(item);
  }
  return opinions.reverse();
}

/** Personal views and moderation history are always lists. */
export function participantOpinionDeckOrder({
  display,
  filter,
}: {
  display: "feed" | "deck";
  filter: ParticipantOpinionFilter;
}) {
  return display === "deck" && (filter === "discover" || filter === "new")
    ? filter
    : undefined;
}
