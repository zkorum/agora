import * as m from "#lib/paraglide/messages.js";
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

/** Personal views and moderation history are always lists. */
export function oneAtATimeOrder({
  votingPresentation,
  filter,
}: {
  votingPresentation: "list" | "one_at_a_time";
  filter: ParticipantOpinionFilter;
}) {
  return votingPresentation === "one_at_a_time" &&
    (filter === "discover" || filter === "new")
    ? filter
    : undefined;
}
