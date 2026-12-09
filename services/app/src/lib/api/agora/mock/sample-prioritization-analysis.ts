import * as m from "#lib/paraglide/messages.js";
import { participantSurveyVisibility } from "$logic/agora/polis-survey-visibility.js";
import {
  type ComparisonAnalysisSnapshot,
  hasPrioritizationResultItems,
  type PrioritizationAnalysis,
  type PrioritizationAnalysisItem,
} from "$logic/agora/prioritization-analysis.js";
import {
  encodePlainText,
  prioritizationItemText,
} from "$logic/agora/prioritization-item.js";
import { surveyObservations } from "$logic/agora/survey-observations.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

import { getSeedOpinionComparisonKey } from "../../../../../../shared/src/seedOpinions.js";
import type { PrioritizationPreviewInput } from "../projects.js";
import {
  samplePrioritizationReportQuestion,
  sampleQvRankingOptions,
  sampleQvTally,
} from "./sample-prioritization-activities.js";

function sampleItems({
  method,
  items,
}: PrioritizationPreviewInput): readonly PrioritizationAnalysisItem[] {
  if (hasPrioritizationResultItems({ method, itemCount: items.length }))
    return items;
  const examples = [
    { id: "sample:trees", text: m.demo_trees() },
    { id: "sample:buses", text: m.demo_buses() },
    { id: "sample:crossings", text: m.demo_crossings() },
    { id: "sample:benches", text: m.demo_benches() },
  ];
  const authoredKeys = new Set(
    items.map(({ content }) =>
      getSeedOpinionComparisonKey(prioritizationItemText(content)),
    ),
  );
  return [
    ...items,
    ...examples
      .filter(
        (item) =>
          !authoredKeys.has(getSeedOpinionComparisonKey(item.text)) &&
          !items.some(({ id }) => id === item.id),
      )
      .map(({ id, text }) => ({ id, content: encodePlainText(text) })),
  ];
}

// Illustrative normalized scores, not an implementation of Solidago.
function sampleRanking({
  items,
  high,
  low,
  offset,
}: {
  items: readonly PrioritizationAnalysisItem[];
  high: number;
  low: number;
  offset: number;
}) {
  return items.map((_, index) => ({
    ...items[(index + offset) % items.length],
    score: high - ((high - low) * index) / Math.max(1, items.length - 1),
  }));
}

export function createSamplePrioritizationAnalysis(
  input: PrioritizationPreviewInput,
): PrioritizationAnalysis {
  const question = samplePrioritizationReportQuestion(input.conversation);
  const visibility = participantSurveyVisibility(question ? [question] : []);
  const surveyQuestion = question && {
    id: question.id,
    title: question.prompt,
    choices: question.options.map(({ label }) => label),
  };
  function surveyAt(counts: readonly number[]) {
    const survey = surveyQuestion ? [{ ...surveyQuestion, counts }] : [];
    return {
      survey: surveyObservations({ survey, visibility, group: undefined }),
      ...(input.audience === "facilitator" && {
        facilitatorSurvey: surveyObservations({
          survey,
          visibility: () => "full",
          group: undefined,
        }),
      }),
    };
  }
  if (input.method === "qv") {
    const tally = sampleQvTally(input);
    return {
      method: "qv",
      allowOpposition: input.allowOpposition,
      tally,
      rankingOptions: sampleQvRankingOptions({ input, tally }),
      ...surveyAt([6, 8, 7, 9, 6, 5, 6, 0]),
    };
  }
  const items = sampleItems(input);

  const pairwise = input.method === "pairwise";
  function snapshot({
    participantCount,
    counts,
    offset = 0,
    high,
    frameItems = items,
  }: {
    participantCount: number;
    counts: readonly number[];
    offset?: number;
    high?: number;
    frameItems?: readonly PrioritizationAnalysisItem[];
  }) {
    // Illustrative task answers, not the number of inferred pairwise preferences.
    const rounds = pairwise
      ? frameItems.length - 1
      : Math.floor(frameItems.length / 2);
    const comparisonCount = participantCount * rounds;
    return {
      participantCount,
      comparisonCount,
      totalParticipantCount: participantCount,
      totalComparisonCount: comparisonCount,
      requiresSurveyCompletion: false,
      statementCount: frameItems.length,
      ...surveyAt(counts),
      communityRanking:
        high === undefined
          ? []
          : sampleRanking({
              items: frameItems,
              offset,
              high,
              low: pairwise ? 0.36 : 0.31,
            }),
    } satisfies ComparisonAnalysisSnapshot;
  }
  const earlyItems = items.slice(0, 2);
  const early = snapshot({
    frameItems: earlyItems,
    participantCount: 2,
    counts: [1, 0, 0, 0, 0, 0, 0, 0],
    offset: 1,
    high: 0.59,
  });
  const mid = snapshot({
    frameItems: items.slice(0, Math.max(2, items.length - 1)),
    participantCount: pairwise ? 7 : 5,
    counts: [2, 2, 2, 2, 2, 2, 2, 2],
    offset: 2,
    high: 0.71,
  });
  const checkpoints = [
    {
      id: 0,
      day: "2026-10-20",
      name: m.conversation_status_open(),
      reason: m.comparison_checkpoint_statements({
        count: formatExactAmount(earlyItems.length),
      }),
      snapshot: snapshot({
        frameItems: earlyItems,
        participantCount: 0,
        counts: [0, 0, 0, 0, 0, 0, 0, 0],
      }),
    },
    {
      id: 1,
      day: "2026-10-21",
      name: m.authoring_participants(),
      reason: m.comparison_checkpoint_participants({
        count: formatExactAmount(early.participantCount),
      }),
      snapshot: early,
    },
    {
      id: 2,
      day: "2026-10-23",
      name: m.comparison_analysis_comparisons(),
      reason: m.comparison_checkpoint_comparisons({
        count: formatExactAmount(mid.comparisonCount),
      }),
      snapshot: mid,
    },
  ];
  return {
    method: input.method,
    current: snapshot({
      participantCount: pairwise ? 12 : 8,
      // An activity-wide survey can include people who haven't ranked any statements.
      counts: [6, 6, 6, 6, 6, 6, 6, 6],
      high: pairwise ? 0.81 : 0.76,
    }),
    checkpoints,
  };
}
