import type { ComparisonReport } from "#lib/api/comparison-report.js";
import type { MappingReport } from "#lib/api/mapping-report.js";
import type {
  PreviewSurveyResult,
  PublishedPreviewAnalysis,
  PublishedPreviewCheckpoint,
} from "#lib/api/published-preview-analysis.js";
import * as m from "#lib/paraglide/messages.js";

import type { PreviewGatheringCollection } from "./activity-preview-input.js";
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
  servedInputMode,
  checkpoint,
}: Pick<
  MappingReport,
  "frame" | "opinions" | "counters" | "servedInputMode"
> & {
  checkpoint: boolean;
}) {
  const presentation = mappingFramePresentation({
    frame,
    opinions,
    servedInputMode,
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
      ranking: frame.ranking.map((row, index) => ({
        id: String(index),
        avgRank: row.avgRank,
        score: row.score,
        content: rankingContent(row.displayContent),
        redactionReason: row.isDeleted ? row.redactionReason : undefined,
      })),
    }
  );
}
function timeline<R extends { createdAt: string }>({
  rows,
  label,
  ids,
}: {
  rows: R[];
  label: (row: R) => string;
  ids?: readonly string[];
}) {
  return rows.map((row, index) => {
    const name = label(row);
    return {
      id: ids?.[index] ?? String(index),
      day: row.createdAt.slice(0, 10),
      name,
      reason: name,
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
    return {
      kind: analysis.kind,
      hasSurvey,
      survey,
      stagedInputMode: analysis.stagedInputMode,
      servedInputMode: analysis.current.servedInputMode,
      current: mappingFrame({ ...analysis.current, checkpoint: false }),
      checkpoints: timeline({
        rows: analysis.current.checkpoints,
        ids: analysis.checkpointIds,
        label: mappingCheckpointLabel,
      }),
    };
  }
  if (analysis.kind === "comparisons") {
    return {
      kind: analysis.kind,
      hasSurvey,
      survey,
      current: comparisonFrame(analysis.current),
      checkpoints: timeline({
        rows: analysis.current.checkpoints,
        ids: analysis.checkpointIds,
        label: comparisonCheckpointLabel,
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

export interface PreviewCheckpointFrame {
  mapping?: ReturnType<typeof mappingFrame>;
  comparison?: ReturnType<typeof comparisonFrame>;
  survey?: PreviewSurveyInput;
}

export type PreviewAnalysisInput =
  | PreviewVotingReportInput
  | {
      kind: "gathering";
      collection: PreviewGatheringCollection;
      survey: PreviewSurveyInput;
    }
  | { kind: "checkpoint"; frame: PreviewCheckpointFrame }
  | { kind: "retry" };

export type ReadPreviewAnalysis = (
  checkpointId?: string,
  invalidate?: () => void,
) => Promise<PreviewAnalysisInput>;

export function previewReportInput({
  report,
  collection,
}: {
  report: PublishedPreviewAnalysis | PublishedPreviewCheckpoint;
  collection?: PreviewGatheringCollection;
}): PreviewAnalysisInput {
  if (report.kind === "checkpoint") {
    if ("missing" in report) return { kind: "checkpoint", frame: {} };
    const survey = previewSurveyInput(report.survey);
    return {
      kind: "checkpoint",
      frame:
        "mapping" in report
          ? {
              mapping: mappingFrame({ ...report.mapping, checkpoint: true }),
              survey,
            }
          : { comparison: comparisonFrame(report.comparison), survey },
    };
  }
  if (
    collection &&
    (report.kind === "restricted" || report.kind === "unavailable")
  )
    return {
      kind: "gathering",
      collection: {
        visibility:
          report.kind === "restricted" ? report.reason : "facilitators_only",
      },
      survey: report,
    };
  if (report.kind === "gathering")
    return {
      kind: "gathering",
      collection:
        collection?.visibility === "everyone" && report.responses
          ? { visibility: "everyone", responses: report.responses }
          : { visibility: "facilitators_only" },
      survey: previewSurveyInput(report.survey),
    };
  return previewVotingReportInput(report);
}

export function previewReportFrame({
  analysis,
  checkpointId,
  frame,
}: {
  analysis: PreviewVotingReportInput | { kind: "refreshing" };
  checkpointId?: string;
  frame?: PreviewCheckpointFrame;
}): PreviewCheckpointFrame & {
  counts?: ParticipantCounts;
} {
  if (analysis.kind === "mapping") {
    const mapping =
      checkpointId === undefined ? analysis.current : frame?.mapping;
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
      checkpointId === undefined ? analysis.current : frame?.comparison;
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
