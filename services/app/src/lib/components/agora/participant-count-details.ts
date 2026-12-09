import * as m from "#lib/paraglide/messages.js";
import type {
  PolisAnalysisCounts,
  PolisOpinion,
} from "$logic/agora/polis-analysis.js";
import type { ComparisonAnalysisCounts } from "$logic/agora/prioritization-analysis.js";
import type { ConversationMetric } from "$ui/agora/view-types.js";
import type { Metric } from "$ui/shared/view-types.js";

interface MappingCountFrame extends PolisAnalysisCounts {
  readonly opinions: readonly Pick<PolisOpinion, "votes">[];
}

type ReportCounts =
  | {
      kind: "mapping";
      displayed: MappingCountFrame;
      latest: PolisAnalysisCounts | undefined;
    }
  | {
      kind: "comparisons";
      displayed: ComparisonAnalysisCounts;
      latest: ComparisonAnalysisCounts | undefined;
    };

export type ParticipantCounts =
  | ReportCounts
  | { kind: "qv"; participantCount: number; open: boolean }
  | { kind: "unavailable" };

function mappingVoteBreakdown({
  voteCount,
  opinions,
}: MappingCountFrame): readonly Metric[] {
  let agree = 0;
  let disagree = 0;
  let unsure = 0;
  for (const { votes } of opinions) {
    agree += votes.agree;
    disagree += votes.disagree;
    unsure += votes.pass;
  }
  // Only present these rows as a breakdown if they account for the whole frame.
  if (agree + disagree + unsure !== voteCount) return [];
  return [
    { label: m.authoring_agree(), value: agree },
    { label: m.authoring_disagree(), value: disagree },
    { label: m.authoring_unsure(), value: unsure },
  ];
}

export interface ParticipantCountItem {
  readonly metric: ConversationMetric;
  readonly label: string;
  readonly value: number | undefined;
  readonly detail: () => {
    readonly primary: Metric | undefined;
    readonly rows: readonly Metric[];
    readonly help: string;
    readonly note?: string;
    readonly exclusions?: {
      readonly reasons: readonly [string, ...string[]];
      readonly count: number;
    };
  };
}

const metricLabels = {
  votes: m.participant_qv_votes,
  comparisons: m.comparison_analysis_comparisons,
  participants: m.authoring_participants,
} satisfies Record<ConversationMetric, () => string>;

function reportItem({
  report,
  metric,
  value,
  total,
  reason,
  latest,
  help,
  breakdown,
}: {
  report: ReportCounts;
  metric: ConversationMetric;
  value: number;
  total: number | undefined;
  reason: () => string;
  latest: number | undefined;
  help: () => string;
  breakdown?: () => readonly Metric[];
}): ParticipantCountItem {
  return {
    metric,
    label: metricLabels[metric](),
    value,
    detail() {
      const rows: Metric[] = [];
      if (latest !== undefined && latest !== value)
        rows.push({ label: m.participant_counts_latest(), value: latest });
      if (breakdown && value > 0) rows.push(...breakdown());
      return {
        primary: {
          label:
            report.kind === "mapping"
              ? m.participant_counts_used_analysis()
              : m.participant_counts_used_ranking(),
          value,
        },
        rows,
        help: help(),
        exclusions:
          total !== undefined && total > value
            ? {
                count: total - value,
                reasons: report.displayed.requiresSurveyCompletion
                  ? [reason(), m.participant_counts_required_survey()]
                  : [reason()],
              }
            : undefined,
      };
    },
  };
}

function participantItem({
  value,
  help,
  note,
  rowLabel = metricLabels.participants(),
}: {
  value?: number;
  help: string;
  note?: string;
  rowLabel?: string;
}): ParticipantCountItem {
  return {
    metric: "participants",
    label: metricLabels.participants(),
    value,
    detail: () => ({
      primary: value === undefined ? undefined : { label: rowLabel, value },
      rows: [],
      help,
      note,
    }),
  };
}

export function participantCountItems(
  counts: ParticipantCounts,
): readonly ParticipantCountItem[] {
  switch (counts.kind) {
    case "mapping": {
      const { displayed, latest } = counts;
      return [
        reportItem({
          report: counts,
          metric: "votes",
          value: displayed.voteCount,
          total: displayed.totalVoteCount,
          reason: m.participant_counts_moderated_votes,
          latest: latest?.voteCount,
          help: m.participant_counts_votes_help,
          breakdown: () => mappingVoteBreakdown(displayed),
        }),
        reportItem({
          report: counts,
          metric: "participants",
          value: displayed.participantCount,
          total: displayed.totalParticipantCount,
          reason: m.participant_counts_moderated_people,
          latest: latest?.participantCount,
          help: m.participant_counts_mapping_people_help,
        }),
      ];
    }
    case "comparisons": {
      const { displayed, latest } = counts;
      const participants = reportItem({
        report: counts,
        metric: "participants",
        value: displayed.participantCount,
        total: displayed.totalParticipantCount,
        reason: m.participant_counts_ineligible_comparison_people,
        latest: latest?.participantCount,
        help: m.participant_counts_ranking_people_help,
      });
      if (displayed.comparisonCount === undefined) return [participants];
      return [
        reportItem({
          report: counts,
          metric: "comparisons",
          value: displayed.comparisonCount,
          total: displayed.totalComparisonCount,
          reason: m.participant_counts_ineligible_comparisons,
          latest: latest?.comparisonCount,
          help: m.participant_counts_comparisons_help,
        }),
        participants,
      ];
    }
    case "qv":
      return [
        participantItem({
          value: counts.participantCount,
          rowLabel: counts.open ? m.authoring_response_preview() : undefined,
          help: m.participant_counts_qv_help(),
          note: counts.open ? m.qv_analysis_open() : undefined,
        }),
      ];
    case "unavailable":
      return [participantItem({ help: m.participant_counts_unavailable() })];
  }
}
