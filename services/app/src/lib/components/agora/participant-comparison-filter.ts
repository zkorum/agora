import * as m from "#lib/paraglide/messages.js";

export function participantComparisonFilters({
  allowStatements,
}: {
  allowStatements: boolean;
}) {
  return [
    { value: "voting", label: m.comparison_analysis_comparisons() },
    ...(allowStatements
      ? ([
          {
            value: "my_statements",
            label: m.polis_filter_my_opinions(),
            description: m.polis_filter_my_opinions_help(),
          },
        ] as const)
      : []),
  ] as const;
}

export type ParticipantComparisonFilter = ReturnType<
  typeof participantComparisonFilters
>[number]["value"];
