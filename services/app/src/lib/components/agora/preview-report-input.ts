import type { ComparisonReport } from "#lib/api/comparison-report.js";
import type { MappingReport } from "#lib/api/mapping-report.js";
import type {
  PreviewSurveyResult,
  PublishedPreviewAnalysis,
} from "#lib/api/published-preview-analysis.js";
import * as m from "#lib/paraglide/messages.js";

import {
  activitySurveyGroups,
  activitySurveyObservations,
  overallSurveyGroup,
} from "./activity-survey-report-presentation.js";
import { comparisonCheckpointLabel } from "./comparison-report-presentation.js";
import {
  mappingCheckpointLabel,
  mappingFramePresentation,
} from "./mapping-report-presentation.js";
import type { ParticipantCounts } from "./participant-count-details.js";
import { qvResultDisplay, rankingContent } from "./ranking-content.js";

// The child only needs keyed presentation rows. In particular it must not
// receive opaque report cursors, internal calculation IDs or source pins.
export function previewSurveyInput(survey: PreviewSurveyResult) {
  if (survey.kind !== "report") return survey;
  const groups = [
    { value: overallSurveyGroup, label: m.polis_analysis_all_participants() },
    ...activitySurveyGroups(survey.rows),
  ];
  return {
    kind: survey.kind,
    hasSurvey: survey.hasSurvey,
    groups: groups.map(({ value, label }, index) => {
      const { project, activity } = activitySurveyObservations({
        rows: survey.rows,
        group: value,
      });
      const localRows = (rows: typeof project) =>
        rows.map((row, i) =>
          row.kind === "available"
            ? {
                ...row,
                id: String(i),
                answers: row.answers.map((answer, j) => ({
                  ...answer,
                  id: String(j),
                })),
              }
            : { ...row, id: String(i) },
        );
      return {
        value: String(index),
        label,
        project: localRows(project),
        activity: localRows(activity),
      };
    }),
  };
}
export type PreviewSurveyInput = ReturnType<typeof previewSurveyInput>;

function mappingFrame({
  frame,
  opinions,
  counters,
  checkpoint,
}: Pick<MappingReport, "frame" | "opinions" | "counters"> & {
  checkpoint: boolean;
}) {
  const presentation = mappingFramePresentation({
    frame,
    opinions,
    checkpoint,
  });
  return {
    counters,
    presentation: {
      opinions: [...presentation.statements.values()],
      candidate: presentation.candidate,
    },
  };
}
function comparisonFrame(report: Pick<ComparisonReport, "frame">) {
  const frame = report.frame;
  return (
    frame && {
      counts: frame.counts,
      ranking: frame.ranking.map(
        ({ avgRank, score, displayContent }, index) => ({
          id: String(index),
          avgRank,
          score,
          content: rankingContent(displayContent),
        }),
      ),
    }
  );
}
function timeline<
  R extends { checkpointSlugId: string; createdAt: string },
  F,
>({
  rows,
  label,
  frame,
}: {
  rows: R[];
  label: (row: R) => string;
  frame: (id: string) => F;
}) {
  return rows.map((row, index) => {
    const name = label(row);
    return {
      id: String(index),
      day: row.createdAt.slice(0, 10),
      name,
      reason: name,
      frame: frame(row.checkpointSlugId),
    };
  });
}
export function previewVotingReportInput(
  analysis: Exclude<PublishedPreviewAnalysis, { kind: "gathering" }>,
) {
  if (analysis.kind === "unavailable" || analysis.kind === "restricted")
    return analysis;
  const survey = previewSurveyInput(analysis.survey);
  const hasSurvey =
    (survey.kind === "report" && survey.hasSurvey) ||
    (analysis.kind === "qv" ? analysis.results : analysis.current).hasSurvey ===
      true;
  if (analysis.kind === "mapping") {
    const history = new Map(
      analysis.history.map(({ checkpointSlugId, report }) => [
        checkpointSlugId,
        report,
      ]),
    );
    return {
      kind: analysis.kind,
      hasSurvey,
      survey,
      stagedInputMode: analysis.stagedInputMode,
      servedInputMode: analysis.current.servedInputMode,
      current: mappingFrame({ ...analysis.current, checkpoint: false }),
      checkpoints: timeline({
        rows: analysis.current.checkpoints,
        label: mappingCheckpointLabel,
        frame: (id) => {
          const report = history.get(id);
          return report && mappingFrame({ ...report, checkpoint: true });
        },
      }),
    };
  }
  if (analysis.kind === "comparisons") {
    const history = new Map(
      analysis.history.map(({ checkpointSlugId, report }) => [
        checkpointSlugId,
        report,
      ]),
    );
    return {
      kind: analysis.kind,
      hasSurvey,
      survey,
      current: comparisonFrame(analysis.current),
      checkpoints: timeline({
        rows: analysis.current.checkpoints,
        label: comparisonCheckpointLabel,
        frame: (id) => {
          const report = history.get(id);
          return report && comparisonFrame(report);
        },
      }),
    };
  }
  const { results } = analysis;
  if (results.status !== "ready")
    return {
      kind: analysis.kind,
      hasSurvey,
      survey,
      results: { status: results.status },
    };
  const items = results.items.map(
    (
      { rank, netUnits, supportUnits, oppositionUnits, displayContent },
      index,
    ) => ({
      id: String(index),
      rank,
      netUnits,
      supportUnits,
      oppositionUnits,
      content: rankingContent(qvResultDisplay(displayContent)),
    }),
  );
  const itemIds = new Map(
    results.items.map(({ itemSlugId }, index) => [itemSlugId, String(index)]),
  );
  const rankings = results.pluralRankings ?? [];
  const defaultIndex = rankings.findIndex(
    ({ optionId }) => optionId === results.defaultPluralOptionId,
  );
  return {
    kind: analysis.kind,
    hasSurvey,
    survey,
    results: {
      status: results.status,
      participantCount: results.participantCount,
      items,
      defaultPluralOptionId:
        defaultIndex >= 0 ? String(defaultIndex) : undefined,
      pluralRankings: rankings.map(({ label, items, sources }, index) => ({
        optionId: String(index),
        label,
        sources: sources.map((source, i) => ({
          id: String(i),
          label:
            source.kind === "unavailable"
              ? m.plural_source_unavailable()
              : source.label,
        })),
        items: items.flatMap(
          ({
            itemSlugId,
            rank,
            netHundredths,
            supportHundredths,
            oppositionHundredths,
          }) => {
            const id = itemIds.get(itemSlugId);
            return id === undefined
              ? []
              : [
                  {
                    id,
                    rank,
                    netHundredths,
                    supportHundredths,
                    oppositionHundredths,
                  },
                ];
          },
        ),
      })),
    },
  };
}
export type PreviewVotingReportInput = ReturnType<
  typeof previewVotingReportInput
>;

export function previewReportFrame({
  analysis,
  checkpointId,
}: {
  analysis: PreviewVotingReportInput;
  checkpointId?: string;
}): {
  mapping?: Extract<PreviewVotingReportInput, { kind: "mapping" }>["current"];
  comparison?: Extract<
    PreviewVotingReportInput,
    { kind: "comparisons" }
  >["current"];
  counts?: ParticipantCounts;
} {
  if (analysis.kind === "mapping") {
    const mapping =
      checkpointId === undefined
        ? analysis.current
        : analysis.checkpoints.find((entry) => entry.id === checkpointId)
            ?.frame;
    return {
      mapping,
      counts: mapping?.counters && {
        kind: "mapping",
        displayed: {
          ...mapping.counters,
          opinions: mapping.presentation.opinions,
        },
        latest: analysis.current.counters,
      },
    };
  }
  if (analysis.kind === "comparisons") {
    const comparison =
      checkpointId === undefined
        ? analysis.current
        : analysis.checkpoints.find((entry) => entry.id === checkpointId)
            ?.frame;
    return {
      comparison,
      counts: comparison && {
        kind: "comparisons",
        displayed: comparison.counts,
        latest: analysis.current?.counts,
      },
    };
  }
  if (analysis.kind === "qv" && analysis.results.status === "ready")
    return {
      counts: {
        kind: "qv",
        open: false,
        participantCount: analysis.results.participantCount,
      },
    };
  return {};
}
