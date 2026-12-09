import * as m from "#lib/paraglide/messages.js";
import {
  rankingSourceChoices,
  rankingSourceKey,
} from "$logic/agora/plural-voting.js";
import { hasSmallPublicSurveyCount } from "$logic/agora/polis-survey-visibility.js";
import type {
  PublishedPluralRanking,
  QvRankingOptions,
} from "$logic/agora/prioritization-analysis.js";
import {
  rankQvItems,
  rawRankingOptions,
  uncalculatedQvRankingOptions,
} from "$logic/agora/prioritization-analysis.js";
import { prioritizationMethods } from "$logic/agora/prioritization-method.js";
import { projectSurveyExampleContent } from "$logic/agora/project-survey-examples.js";

import type { ProjectSurveyQuestion } from "../../../../../../shared/src/projectSurvey.js";
import type { CreatedProjectConversation } from "../conversation-setup.js";
import type { ParticipantConversationCard } from "../participant-project.js";
import type { PrioritizationPreviewInput } from "../projects.js";
import {
  closingQvMappingSolution,
  sampleMappingPartition,
} from "./sample-polis-analysis.js";
import {
  capturedLinkedQuestion,
  type SampleGroupSource,
  samplePluralTally,
  sampleQvBallots,
} from "./sample-qv-ballots.js";

// The two Riverside captures share the original statement identities and raw totals.
const starterStatements = [
  {
    content: [
      "<p><strong>Build a protected cycle lane between Riverside and the station.</strong> My daughter and I ride most of the way to school, but we get off and walk the last two blocks. At the bakery the painted lane disappears just where delivery vans pull out. A route that stops there still leaves the hardest part of the trip to us.</p>",
      "<p>Start with the stretch from Mill Bridge to the station entrance. Keep the loading bay outside the bakery and take the lane behind it, with a raised crossing where people carry deliveries across. Leave enough room at the turn for a cargo bike or an adapted tricycle.</p>",
      "<p><strong>Try it for one school term.</strong> Use temporary dividers before moving the kerb. Ask the bakery staff to mark any awkward deliveries on a paper map, and have the school count how many families still get off and walk at the corner.</p>",
      "<p>At the end of term, take a ride along the route with those families and the delivery drivers. Use their notes to decide where to move the crossing before paying for permanent works.</p>",
    ].join(""),
  },
  {
    content: "Keep the public library open on Sundays.",
  },
  {
    content: "Add a shaded play area to Riverside Park.",
  },
  {
    content:
      "<p>Run a late bus on Friday and Saturday nights. The last train arrives at 11:10, ten minutes after the last bus leaves. People who finish the evening shift at the hospital face the same gap.</p><p>For three months, hold one bus at the station until 11:25 and route it past the hospital on the way to Riverside. Count boardings at both stops before deciding whether to keep it.</p>",
  },
  {
    content: "Make the riverside footpath accessible to wheelchair users.",
  },
];
const items = starterStatements.map(({ content }) => content);
const description = "Which improvements should Riverside fund first?";
const sampleUsername = "riverside_team";

export function sampleQvTally({
  conversation,
  items: ballotItems,
  allowOpposition,
}: Extract<PrioritizationPreviewInput, { method: "qv" }>) {
  if (
    !allowOpposition ||
    conversation?.status !== "closed" ||
    conversation.sampleQvSeedIds?.length !== starterStatements.length ||
    conversation.setup.conversationType !== "prioritizing" ||
    conversation.setup.prioritizationType !== "qv" ||
    conversation.seedIds.length !== starterStatements.length
  )
    return undefined;
  const setup = conversation.setup;
  const byId = new Map(
    conversation.seedIds.map((id, i) => [id, setup.seedStatements[i]?.content]),
  );
  // The served items may omit moderated statements. Never restore one from a fixture.
  if (
    ballotItems.some(
      ({ id, content }) => !byId.has(id) || byId.get(id) !== content,
    )
  )
    return undefined;
  const visible = new Set(ballotItems.map((item) => item.id));
  const ballots = sampleQvBallots(conversation.sampleQvCapture);
  const totals = [];
  for (const [index, statement] of starterStatements.entries()) {
    const id = conversation.sampleQvSeedIds[index];
    if (byId.get(id) !== statement.content) return undefined;
    if (!visible.has(id)) continue;
    let supportUnits = 0;
    let oppositionUnits = 0;
    for (const { votes } of ballots) {
      supportUnits += Math.max(0, votes[index]);
      oppositionUnits += Math.max(0, -votes[index]);
    }
    totals.push({
      id,
      ...statement,
      supportUnits,
      oppositionUnits,
      netUnits: supportUnits - oppositionUnits,
    });
  }
  return {
    participantCount: ballots.length,
    rows: rankQvItems(totals),
  };
}

function hasStarterQvSetup(row: CreatedProjectConversation) {
  const { setup } = row;
  return (
    setup.conversationType === "prioritizing" &&
    setup.prioritizationType === "qv" &&
    !row.linkedConversation &&
    setup.description === description &&
    setup.seedStatements.length === items.length &&
    setup.seedStatements.every(({ content }, i) => content === items[i])
  );
}

/** Legacy starters had random IDs. Recover only the untouched activity from
 * the original default project's batch; never infer a tally for a new copy. */
export function legacySampleQvActivity({
  projectSlug,
  conversations,
}: {
  projectSlug: string;
  conversations: readonly CreatedProjectConversation[];
}) {
  const starterDates = { bws: new Set<string>(), pairwise: new Set<string>() };
  for (const row of conversations) {
    if (
      row.projectSlug === projectSlug &&
      "comparisonMethod" in row.setup &&
      row.setup.description === description &&
      hasStarterComparisonSetup(row)
    )
      starterDates[row.setup.comparisonMethod].add(row.createdAt);
  }
  const candidates = conversations.filter(
    (row) =>
      row.projectSlug === projectSlug &&
      starterDates.bws.has(row.createdAt) &&
      starterDates.pairwise.has(row.createdAt) &&
      row.revision === 0 &&
      hasStarterQvSetup(row),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

function sampleAuthors({
  seedIds,
  createdAt,
}: Pick<CreatedProjectConversation, "seedIds" | "createdAt">) {
  return Object.fromEntries(
    seedIds.map((id) => [id, { username: sampleUsername, createdAt }]),
  );
}

/** Sharing the stock activity must not replace a different or missing byline. */
export function hasSampleComparisonBylines(row: CreatedProjectConversation) {
  return row.seedIds.every((id) => {
    const author = row.publicComparisonItemAuthors?.[id];
    return (
      author?.username === sampleUsername && author.createdAt === row.createdAt
    );
  });
}

// The three starter methods were published together, with the same five items.
// Older snapshots have random IDs and no comparison bylines.
export function sampleComparisonBylineRestorer({
  projectSlug,
  conversations,
}: {
  projectSlug: string;
  conversations: readonly ParticipantConversationCard[];
}) {
  const starter = conversations.find(
    (row) =>
      row.projectSlug === projectSlug &&
      "seedIds" in row &&
      hasStarterQvSetup(row),
  );
  return (row: CreatedProjectConversation): CreatedProjectConversation => {
    if (
      !starter ||
      row.projectSlug !== projectSlug ||
      row.createdAt !== starter.createdAt ||
      row.publicComparisonItemAuthors ||
      row.linkedSourceAtPublish ||
      row.setup.description !== description ||
      !hasStarterComparisonSetup(row)
    )
      return row;
    return { ...row, publicComparisonItemAuthors: sampleAuthors(row) };
  };
}

const ageQuestionId = "6504f367-28b3-4f4f-a24a-55187235c9ab";
const locationQuestionId = "eb3ec506-3efa-4af8-ae0c-78bb90f42394";
const ageOption = {
  id: "c23a07b1-29f8-4e31-b113-f904e703ec61",
  sources: [
    { kind: "activitySurvey" as const, questionId: ageQuestionId, version: 1 },
  ],
};

/** All named options use the same synthetic allocation capture as Raw. Closing
 * resolves against the immutable Riverside sources, not today's survey labels. */
export function sampleQvRankingOptions({
  input,
  tally,
}: {
  input: Extract<PrioritizationPreviewInput, { method: "qv" }>;
  tally: ReturnType<typeof sampleQvTally>;
}): QvRankingOptions {
  const conversation = input.conversation;
  const setup = conversation?.setup;
  const config =
    input.rankingConfig ??
    (setup && "seedStatements" in setup ? setup.rankingConfig : undefined);
  if (!config?.enabled || !config.options.length) return rawRankingOptions();
  if (!tally || !conversation?.sampleQvSeedIds)
    return uncalculatedQvRankingOptions(config);
  const sources =
    input.rankingSources ??
    rankingSourceChoices({
      projectSources: [],
      projectSurvey: undefined,
      activitySurvey: conversation.settings?.activitySurvey,
    });
  const byId = new Map(
    conversation.sampleQvSeedIds.map((id, index) => [id, index]),
  );
  const ballots = sampleQvBallots(conversation.sampleQvCapture);
  const live = conversation.closedResultInputMode === "live";
  const linkedMappingId =
    conversation.linkedConversation?.sourceId.toLowerCase();
  const capturedMappingId = conversation.sampleQvMappingId?.toLowerCase();
  const current = new Map(
    sources.map((choice) => [rankingSourceKey(choice.source), choice]),
  );
  const plural = config.options.map((option): PublishedPluralRanking => {
    const choices = option.sources.map((source) =>
      current.get(rankingSourceKey(source)),
    );
    const groupSources = option.sources.map((source, i): SampleGroupSource => {
      const choice = choices[i];
      if (live && (!choice || choice.noMappingGroups))
        return { kind: "omitted" };
      if (source.kind === "linkedMappingSurvey") {
        const mappingId = source.conversationId.toLowerCase();
        if (mappingId !== linkedMappingId) return { kind: "omitted" };
        if (mappingId === capturedMappingId && source.version === 1) {
          const answer = capturedLinkedQuestion({
            questionId: source.questionId,
            capture: conversation.sampleQvCapture,
          });
          if (answer) return answer;
        }
      }
      if (source.kind === "mapping") {
        const fixture =
          source.conversationId.toLowerCase() === capturedMappingId;
        const solution = live
          ? choice?.mappingSolution
          : fixture
            ? closingQvMappingSolution
            : undefined;
        if (!solution) return { kind: "omitted" };
        // Never join ballot slots by group count alone, or across Mappings.
        const partition = fixture
          ? sampleMappingPartition(solution.groups)
          : [];
        return partition
          ? { kind: "mapping", solution, partition }
          : { kind: "omitted" };
      }
      if (source.kind === "activitySurvey" && source.version === 1) {
        const questionId = source.questionId.toLowerCase();
        if (questionId === ageQuestionId) return { kind: "age" };
        if (questionId === locationQuestionId && conversation.sampleQvCapture)
          return { kind: "location" };
      }
      // These ballots have no recorded answer or assignment for newly authored
      // sources. A current catalog entry is not evidence that it existed at close.
      return { kind: live ? "unmatched" : "omitted" };
    });
    const result = samplePluralTally({ ballots, sources: groupSources });
    // A readable activity title alone is not permission to publish its group
    // analysis. Check the audience's catalog, without using it to relabel or
    // rescore the frozen input. A hidden source also hides joint coverage.
    const readable = choices.map(
      (choice, i) =>
        !!choice?.title &&
        (groupSources[i].kind !== "mapping" || !!choice.mappingSolution),
    );
    const showCoverage = readable.every(Boolean);
    const rows = tally.rows
      .flatMap((row) => {
        const index = byId.get(row.id);
        return index === undefined
          ? []
          : [{ ...row, adjustedScore: result.score(index) }];
      })
      .sort((a, b) => b.adjustedScore - a.adjustedScore);
    let rank = 0;
    return {
      id: option.id,
      label: option.label,
      sources: option.sources.map((pin, i) => {
        const choice = choices[i];
        const display = choice?.title ? choice : undefined;
        const source = groupSources[i];
        const solution =
          display && readable[i] && source.kind === "mapping"
            ? source.solution
            : undefined;
        const sizes = solution?.groups.map((g) => g.participantCount);
        const showGroups =
          solution &&
          sizes &&
          !hasSmallPublicSurveyCount([
            ...sizes,
            solution.participantCount - sizes.reduce((a, b) => a + b, 0),
          ]);
        return {
          kind: pin.kind,
          title: display?.title,
          originTitle: display?.originTitle,
          reference: display?.source,
          mappingInput: solution
            ? {
                mode: live ? "live" : "closing",
                groupCount: solution.groups.length,
                solution: showGroups ? solution : undefined,
              }
            : undefined,
        };
      }),
      status: "available",
      coverage: showCoverage ? result.coverage : { status: "withheld" },
      rows: rows.map((row, index) => {
        if (row.adjustedScore !== rows[index - 1]?.adjustedScore)
          rank = index + 1;
        return { ...row, rank };
      }),
    };
  });
  return {
    configuredDefaultId: config.defaultOptionId,
    effectiveDefaultId: config.defaultOptionId,
    plural,
  };
}
// Keep option identities stable across locales, edits, and shared demo links.
function ageOptionId(index: number) {
  return `0ba3a5bd-fc33-41b6-9acf-${String(index + 1).padStart(12, "0")}`;
}

function ageQuestion(): ProjectSurveyQuestion {
  const { prompt, options } = projectSurveyExampleContent("age");
  return {
    id: ageQuestionId,
    prompt,
    options: options.map(({ label }, index) => ({
      id: ageOptionId(index),
      label,
    })),
    required: false,
    multiple: false,
    minSelections: 1,
    isPublicAggregateSuppressionEnabled: true,
  };
}

function locationQuestion(): ProjectSurveyQuestion {
  const { prompt, options } = projectSurveyExampleContent("location");
  return {
    id: locationQuestionId,
    prompt,
    required: false,
    multiple: false,
    minSelections: 1,
    isPublicAggregateSuppressionEnabled: true,
    options: options.map(({ label }, i) => ({
      label,
      id: `94ed5b12-19cc-47c6-85f4-${String(i + 1).padStart(12, "0")}`,
    })),
  };
}

export function withRiversideQvSurveyQuestions(
  row: CreatedProjectConversation,
): CreatedProjectConversation {
  const questions = row.settings?.activitySurvey?.questions;
  if (!row.sampleQvSeedIds || questions?.length !== 1) return row;
  const [question] = questions;
  const original = ageQuestion();
  // Other settings may have changed. Extend only the original, unedited seed
  // question; never recreate a removed survey or append to a customized one.
  if (
    !samplePrioritizationReportQuestion(row) ||
    question.prompt !== original.prompt ||
    (question.promptSemanticVersion ?? 1) !== 1 ||
    question.required ||
    !question.isPublicAggregateSuppressionEnabled ||
    question.options.some(
      (option, i) =>
        option.label !== original.options[i].label ||
        (option.semanticVersion ?? 1) !== 1,
    )
  )
    return row;
  return {
    ...row,
    // Revision zero identifies the untouched, portable example.
    revision: row.revision === 0 ? 0 : row.revision + 1,
    settings: {
      ...row.settings,
      activitySurvey: { questions: [question, locationQuestion()] },
    },
  };
}

function hasStarterComparisonSetup(conversation: CreatedProjectConversation) {
  const { setup } = conversation;
  return (
    !conversation.linkedConversation &&
    conversation.seedIds.length === items.length &&
    setup.conversationType === "prioritizing" &&
    setup.prioritizationType === "comparisons" &&
    setup.seedOpinions.length === items.length &&
    setup.seedOpinions.every((content, index) => content === items[index])
  );
}

function isStarterComparison(conversation: CreatedProjectConversation) {
  return (
    hasStarterComparisonSetup(conversation) &&
    hasSampleComparisonBylines(conversation)
  );
}

export function withLegacyComparisonSurvey(
  row: CreatedProjectConversation,
): CreatedProjectConversation {
  if (row.revision !== 0 || row.settings || !isStarterComparison(row))
    return row;
  return {
    ...row,
    settings: { activitySurvey: { questions: [ageQuestion()] } },
  };
}

export function samplePrioritizationReportQuestion(
  conversation: CreatedProjectConversation | undefined,
) {
  if (!conversation) return undefined;
  if (!conversation.sampleQvSeedIds && !isStarterComparison(conversation))
    return undefined;
  return conversation.settings?.activitySurvey?.questions.find(
    (question) =>
      question.id === ageQuestionId &&
      !question.multiple &&
      (question.semanticVersion ?? 1) === 1 &&
      question.options.length === 8 &&
      question.options.every((option, i) => option.id === ageOptionId(i)),
  );
}

export function samplePrioritizationActivities({
  projectSlug,
  createdAt,
  newId,
}: {
  projectSlug: string;
  createdAt: string;
  newId: () => string;
}): CreatedProjectConversation[] {
  return prioritizationMethods.map((method) => {
    const activity = {
      projectSlug,
      createdAt,
      id: newId(),
      revision: 0,
      seedIds: items.map(() => newId()),
      settings: {
        activitySurvey: {
          questions:
            method === "qv"
              ? [ageQuestion(), locationQuestion()]
              : [ageQuestion()],
        },
      },
    };
    if (method === "qv")
      return {
        ...activity,
        sampleQvSeedIds: activity.seedIds,
        sampleQvCapture: "riverside-groups",
        // QV publishes its tally after voting closes.
        status: "closed",
        setup: {
          conversationType: "prioritizing",
          prioritizationType: "qv",
          title: m.draft_preview_qv(),
          description,
          allowOpposition: true,
          rankingConfig: {
            enabled: true,
            defaultOptionId: ageOption.id,
            options: [{ ...ageOption, label: m.project_survey_age() }],
          },
          seedStatements: items.map((content) => ({ content })),
        },
      };
    return {
      ...activity,
      status: "open",
      publicComparisonItemAuthors: sampleAuthors(activity),
      setup: {
        conversationType: "prioritizing",
        prioritizationType: "comparisons",
        comparisonMethod: method,
        title:
          method === "pairwise"
            ? m.draft_preview_pairwise()
            : m.draft_preview_bws(),
        description,
        allowParticipantStatements: true,
        seedOpinions: items,
      },
    };
  });
}
