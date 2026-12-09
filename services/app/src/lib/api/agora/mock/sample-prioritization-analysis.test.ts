import { expect, test } from "vitest";

import { hasSwitchableClosedResult } from "#lib/api/agora/conversation-setup.js";
import type { PrioritizationPreviewInput } from "#lib/api/agora/projects.js";
import { servedMappingSolution } from "$logic/agora/polis-analysis.js";
import {
  personalQvRanking,
  rawRankingOptions,
} from "$logic/agora/prioritization-analysis.js";

import { pluralCoverageSchema } from "../../../../../../shared/src/types/pluralCoverage.js";
import { samplePolisAnalysis } from "./sample-polis-analysis.js";
import { samplePrioritizationActivities } from "./sample-prioritization-activities.js";
import { createSamplePrioritizationAnalysis } from "./sample-prioritization-analysis.js";
import { samplePluralTally } from "./sample-qv-ballots.js";

test("overlap disclosure checks exact source presence cells, not group IDs or just marginals", () => {
  const votes = [1, 0, 0, 0, 0] as const;
  const ballots = Array.from({ length: 20 }, () => ({ votes }));
  function read(onlyA: number) {
    // Both: 5, neither: 5, exactly one: 10. All margins are safe in both runs.
    const masks = [
      ...Array<string>(5).fill("ab"),
      ...Array<string>(5).fill(""),
      ...Array<string>(onlyA).fill("a"),
      ...Array<string>(10 - onlyA).fill("b"),
    ];
    return samplePluralTally({
      ballots,
      sources: ["a", "b"].map((key) => ({
        kind: "linkedSurveyAnswer",
        answers: masks.map((mask, i) => (mask.includes(key) ? i : undefined)),
      })),
    });
  }
  expect(pluralCoverageSchema.parse(read(5).coverage)).toEqual({
    status: "measured",
    eligibleBallots: 20,
    matchedAnySource: 15,
    matchedEverySource: 5,
    sources: [
      { status: "measured", matchedBallots: 10 },
      { status: "measured", matchedBallots: 10 },
    ],
  });
  expect(read(1).coverage).toEqual({ status: "withheld" });
  expect(
    pluralCoverageSchema.safeParse({ status: "withheld", eligibleBallots: 20 })
      .success,
  ).toBe(false);
  expect(
    samplePluralTally({
      ballots,
      sources: [{ kind: "unmatched" }, { kind: "omitted" }],
    }).coverage,
  ).toEqual({
    status: "sourcesOmitted",
    eligibleBallots: 20,
    sources: [{ status: "measured", matchedBallots: 0 }, { status: "omitted" }],
  });
  expect(
    samplePluralTally({ ballots: [], sources: [{ kind: "unmatched" }] })
      .coverage,
  ).toEqual({ status: "withheld" });
});

test("the public contract rejects impossible totals and small populations recoverable by subtraction", () => {
  const measured = {
    status: "measured",
    eligibleBallots: 20,
    matchedAnySource: 10,
    matchedEverySource: 10,
    sources: [{ status: "measured", matchedBallots: 10 }],
  };
  expect(pluralCoverageSchema.safeParse(measured).success).toBe(true);
  for (const invalid of [
    { ...measured, matchedAnySource: 15 },
    { ...measured, eligibleBallots: 12 },
    {
      status: "sourcesOmitted",
      eligibleBallots: 12,
      sources: [...measured.sources, { status: "omitted" }],
    },
  ]) {
    expect(pluralCoverageSchema.safeParse(invalid).success).toBe(false);
  }
});

test.each(["pairwise", "bws"] as const)(
  "%s shows the same checkpoint history to both audiences and protects small survey counts",
  (method) => {
    const conversation = samplePrioritizationActivities({
      projectSlug: "riverside",
      createdAt: "2026-10-19T10:00:00Z",
      newId: () => crypto.randomUUID(),
    }).find(
      ({ setup }) =>
        "comparisonMethod" in setup && setup.comparisonMethod === method,
    );
    if (!conversation || !("seedOpinions" in conversation.setup))
      throw new Error("Missing sample comparison");
    const input = {
      method,
      items: conversation.setup.seedOpinions.map((content, index) => ({
        id: conversation.seedIds[index],
        content,
      })),
      conversation,
    };
    const participant = createSamplePrioritizationAnalysis({
      ...input,
      audience: "participant",
    });
    const facilitator = createSamplePrioritizationAnalysis({
      ...input,
      audience: "facilitator",
    });
    if (participant.method === "qv" || facilitator.method === "qv")
      throw new Error("Expected comparison results");
    expect(participant.checkpoints).toHaveLength(
      facilitator.checkpoints.length,
    );
    for (const [
      index,
      { snapshot, ...checkpoint },
    ] of participant.checkpoints.entries()) {
      expect(facilitator.checkpoints[index]).toMatchObject({
        ...checkpoint,
        snapshot: {
          participantCount: snapshot.participantCount,
          statementCount: snapshot.statementCount,
          communityRanking: snapshot.communityRanking,
          comparisonCount: snapshot.comparisonCount,
        },
      });
    }
    // At this checkpoint two statements permit one comparison task per participant.
    const early = participant.checkpoints[1].snapshot;
    expect(early.comparisonCount).toBe(early.participantCount);
    expect(early.survey[0]).toMatchObject({ kind: "suppressed" });
    expect(participant.checkpoints[1].snapshot.survey[0]).not.toHaveProperty(
      "total",
    );
    expect(early).not.toHaveProperty("facilitatorSurvey");
    const facilitatorFrame = facilitator.checkpoints[1].snapshot;
    expect(facilitatorFrame.survey).toEqual(early.survey);
    expect(facilitatorFrame.facilitatorSurvey?.[0]).toMatchObject({
      kind: "available",
      total: 1,
    });

    // Copying the example's statements does not copy its report.
    const copy = createSamplePrioritizationAnalysis({
      ...input,
      conversation: { ...conversation, publicComparisonItemAuthors: undefined },
      audience: "participant",
    });
    if (copy.method === "qv") throw new Error("Expected comparison results");
    expect(copy.current.survey).toEqual([]);
    expect(
      copy.checkpoints.every(({ snapshot }) => !snapshot.survey.length),
    ).toBe(true);
  },
);

test.each(["participant", "facilitator"] as const)(
  "QV withholds the open tally from the %s report independently of survey results",
  (audience) => {
    const conversation = samplePrioritizationActivities({
      projectSlug: "riverside",
      createdAt: "2026-10-19T10:00:00Z",
      newId: () => crypto.randomUUID(),
    }).find(({ setup }) => "seedStatements" in setup);
    if (!conversation || !("seedStatements" in conversation.setup))
      throw new Error("Missing QV example");
    const input = {
      method: "qv",
      audience,
      allowOpposition: true,
      items: conversation.setup.seedStatements.map(({ content }, index) => ({
        id: conversation.seedIds[index],
        content,
      })),
    } as const;
    const open = createSamplePrioritizationAnalysis({
      ...input,
      conversation: { ...conversation, status: "open" },
    });
    expect(open).toMatchObject({
      tally: undefined,
      survey: [{ kind: "available", total: 47 }],
    });
    const closed = createSamplePrioritizationAnalysis({
      ...input,
      conversation,
    });
    expect(closed).toMatchObject({
      tally: {
        participantCount: 12,
        rows: [
          { rank: 1, netUnits: 7 },
          { rank: 2, netUnits: 5 },
          { rank: 3, netUnits: 0 },
          { rank: 3, netUnits: 0 },
          { rank: 5, netUnits: -1, supportUnits: 2, oppositionUnits: 3 },
        ],
      },
    });
    // A copy of the statements and questionnaire does not carry the original votes.
    const copy = createSamplePrioritizationAnalysis({
      ...input,
      conversation: {
        ...conversation,
        id: crypto.randomUUID(),
        sampleQvSeedIds: undefined,
      },
    });
    expect(copy).toMatchObject({ tally: undefined, survey: [] });
    const reordered = createSamplePrioritizationAnalysis({
      ...input,
      conversation,
      items: [...input.items].reverse(),
    });
    expect(reordered).toEqual(closed);
    const rewritten = createSamplePrioritizationAnalysis({
      ...input,
      conversation,
      items: [
        { ...input.items[0], content: "A new proposal" },
        ...input.items.slice(1),
      ],
    });
    expect(rewritten).toMatchObject({ tally: undefined });
  },
);

test("moderation filters both rankings; each option uses its own group evidence on the same captured ballots", () => {
  const conversation = samplePrioritizationActivities({
    projectSlug: "riverside",
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).find((row) => row.sampleQvCapture);
  if (
    !conversation ||
    !("seedStatements" in conversation.setup) ||
    !conversation.setup.rankingConfig
  )
    throw new Error("Missing published plural ranking");
  const { setup } = conversation;
  const input = {
    method: "qv",
    allowOpposition: true,
    audience: "participant",
    conversation,
    items: setup.seedStatements.flatMap(({ content }, i) =>
      i === 1 ? [] : [{ content, id: conversation.seedIds[i] }],
    ),
  } as const;
  const available = createSamplePrioritizationAnalysis(input);
  if (available.method !== "qv") throw new Error("Expected QV");
  const ranking = available.rankingOptions.plural[0];
  if (ranking.status !== "available")
    throw new Error("Missing adjusted scores");
  expect(available.rankingOptions.effectiveDefaultId).toBe(ranking.id);
  expect(ranking.coverage.status).toBe("measured");
  expect(ranking.rows.map((r) => [r.rank, r.adjustedScore])).toEqual([
    [1, 2.65],
    [2, 0],
    [2, 0],
    [4, -0.32],
  ]);
  expect(available.tally?.rows.map((r) => r.id)).not.toContain(
    conversation.seedIds[1],
  );
  // QV overlap and Mapping group sizes have different denominators and
  // disclosure checks. Two QV members of the first cohort are possible, but
  // its small Mapping-wide population must not be sent with the report.
  const mapping = {
    kind: "mapping" as const,
    conversationId: crypto.randomUUID(),
  };
  const live = createSamplePrioritizationAnalysis({
    ...input,
    conversation: {
      ...conversation,
      sampleQvMappingId: mapping.conversationId,
      closedResultInputMode: "live",
    },
    rankingConfig: {
      enabled: true,
      options: [{ id: ranking.id, label: ranking.label, sources: [mapping] }],
      defaultOptionId: ranking.id,
    },
    rankingSources: [
      {
        source: mapping,
        title: "Riverside",
        mappingSolution: {
          participantCount: 12,
          groups: [
            { id: "green", name: "Small group", participantCount: 2 },
            { id: "access-trial", name: "Other group", participantCount: 10 },
          ],
        },
      },
    ],
  });
  expect(live).toMatchObject({
    rankingOptions: {
      plural: [
        {
          coverage: {
            status: "measured",
            matchedEverySource: 6,
            eligibleBallots: 12,
            sources: [{ status: "measured", matchedBallots: 6 }],
          },
          sources: [
            {
              mappingInput: {
                mode: "live",
                groupCount: 2,
                solution: undefined,
              },
            },
          ],
        },
      ],
    },
  });
  // Even a retained option ID cannot relabel a different run's scores.
  const changed = createSamplePrioritizationAnalysis({
    ...input,
    rankingSources: [],
    rankingConfig: {
      enabled: true,
      defaultOptionId: ranking.id,
      options: [
        {
          id: ranking.id,
          label: "Different source",
          sources: [{ kind: "mapping", conversationId: crypto.randomUUID() }],
        },
      ],
    },
  });
  expect(changed).toMatchObject({
    tally: available.tally,
    rankingOptions: {
      configuredDefaultId: ranking.id,
      effectiveDefaultId: ranking.id,
      plural: [{ status: "available", coverage: { status: "withheld" } }],
    },
  });
  const legacy = createSamplePrioritizationAnalysis({
    ...input,
    conversation: {
      ...conversation,
      sampleQvCapture: undefined,
    },
  });
  expect(legacy).toMatchObject({
    tally: { participantCount: 4 },
    rankingOptions: {
      effectiveDefaultId: ranking.id,
      plural: [{ status: "available", coverage: { status: "withheld" } }],
    },
  });
  const withoutSurvey = {
    ...input,
    rankingSources: [],
    conversation: { ...conversation, settings: undefined },
  };
  for (const audience of ["participant", "facilitator"] as const) {
    expect(
      createSamplePrioritizationAnalysis({ ...withoutSurvey, audience }),
    ).toMatchObject({
      rankingOptions: {
        plural: [
          {
            status: "available",
            coverage: { status: "withheld" },
            sources: [{ kind: "activitySurvey", title: undefined }],
            rows: ranking.rows,
          },
        ],
      },
    });
  }
  expect(
    createSamplePrioritizationAnalysis({
      ...withoutSurvey,
      conversation: {
        ...withoutSurvey.conversation,
        closedResultInputMode: "live",
      },
    }),
  ).toMatchObject({
    rankingOptions: {
      effectiveDefaultId: ranking.id,
      plural: [{ status: "available", coverage: { status: "withheld" } }],
    },
  });
  expect(
    createSamplePrioritizationAnalysis({
      ...input,
      rankingConfig: { ...conversation.setup.rankingConfig, enabled: false },
    }),
  ).toMatchObject({
    rankingOptions: rawRankingOptions(),
    tally: available.tally,
  });
});

test("the four-ballot Closing option keeps its three-group Mapping; Live resolves the current candidate before combining sources", () => {
  const qv = samplePrioritizationActivities({
    projectSlug: "riverside",
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).find((row) => row.sampleQvCapture);
  if (!qv || !("seedStatements" in qv.setup) || !qv.setup.rankingConfig)
    throw new Error("Missing sample");
  const { setup } = qv;
  const option = qv.setup.rankingConfig.options[0];
  const question = option.sources[0];
  const mapping = {
    kind: "mapping" as const,
    conversationId: crypto.randomUUID(),
  };
  const options = [{ ...option, sources: [question, mapping] }];
  const items = setup.seedStatements.map(({ content }, i) => ({
    content,
    id: qv.seedIds[i],
  }));
  const read = ({
    mode,
    count,
  }: {
    mode: "closing" | "live";
    count: number;
  }) => {
    const report = createSamplePrioritizationAnalysis({
      conversation: {
        ...qv,
        sampleQvCapture: undefined,
        sampleQvMappingId: mapping.conversationId,
        closedResultInputMode: mode,
      },
      rankingConfig: { enabled: true, options, defaultOptionId: "raw" },
      rankingSources: [
        { source: question, title: "Age" },
        {
          source: mapping,
          title: "Mapping",
          mappingSolution: servedMappingSolution({
            analysis: samplePolisAnalysis(),
            preferred: count,
          }),
        },
      ],
      method: "qv",
      allowOpposition: true,
      audience: "participant",
      items,
    });
    if (report.method !== "qv") throw new Error("Missing QV result");
    expect(report.rankingOptions.effectiveDefaultId).toBe("raw");
    const ranking = report.rankingOptions.plural[0];
    if (ranking.status !== "available")
      throw new Error("Missing adjusted scores");
    expect(ranking.coverage).toEqual({ status: "withheld" });
    return ranking.rows.map(({ rank, adjustedScore }) => [rank, adjustedScore]);
  };
  // Independent expected values: pinned plural-qf on positive and negative
  // squared allocations, then subtract the two roots and round once.
  const frozen = [
    [1, 7.46],
    [2, 5.15],
    [3, 0],
    [3, 0],
    [5, -2.59],
  ];
  expect(read({ mode: "closing", count: 2 })).toEqual(frozen);
  expect(read({ mode: "live", count: 3 })).toEqual(frozen);
  expect(read({ mode: "live", count: 2 })).toEqual([
    [1, 6.35],
    [2, 4.44],
    [3, 0],
    [3, 0],
    [5, -2.59],
  ]);
});

test("a removed linked question retains its Closing matches but Live cannot borrow matches from its Mapping", () => {
  const qv = samplePrioritizationActivities({
    projectSlug: "riverside",
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).find((row) => row.sampleQvCapture);
  if (!qv || !("seedStatements" in qv.setup))
    throw new Error("Missing QV fixture");
  const mapping = crypto.randomUUID();
  const source = {
    kind: "linkedMappingSurvey" as const,
    conversationId: mapping.toUpperCase(),
    questionId: "39A2CA95-4F3E-4D19-8F61-CDDFB944EE93",
    version: 1,
  };
  const option = {
    id: crypto.randomUUID(),
    label: "Travel",
    sources: [source],
  };
  const input = {
    method: "qv",
    allowOpposition: true,
    audience: "participant",
    rankingConfig: {
      enabled: true,
      options: [option],
      defaultOptionId: option.id,
    },
    rankingSources: [
      {
        source: { kind: "mapping", conversationId: mapping },
        title: "Riverside",
      },
    ],
    items: qv.setup.seedStatements.map(({ content }, i) => ({
      content,
      id: qv.seedIds[i],
    })),
    conversation: {
      ...qv,
      sampleQvCapture: undefined,
      sampleQvMappingId: mapping,
      linkedConversation: {
        sourceId: mapping,
        selection: "all" as const,
        closeSourceOnPublish: false,
        selectedIds: [],
        reviews: [],
      },
    },
  } satisfies PrioritizationPreviewInput;
  for (const [mode, score] of [
    ["closing", 4.93],
    ["live", 3.61],
  ] as const) {
    const report = createSamplePrioritizationAnalysis({
      ...input,
      conversation: { ...input.conversation, closedResultInputMode: mode },
    });
    if (report.method !== "qv") throw new Error("Missing QV report");
    const ranking = report.rankingOptions.plural[0];
    if (ranking.status !== "available")
      throw new Error("Missing linked survey ranking");
    expect(ranking.rows[0]).toMatchObject({
      adjustedScore: score,
      supportUnits: 7,
      oppositionUnits: 0,
    });
    expect(ranking.coverage).toEqual({ status: "withheld" });
    expect(report.rankingOptions.effectiveDefaultId).toBe(option.id);
  }
});

test("closed QV settings apply to a current result only while its published ballot has a tally", () => {
  const conversation = samplePrioritizationActivities({
    projectSlug: "riverside",
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).find(({ setup }) => "seedStatements" in setup);
  if (!conversation || !("seedStatements" in conversation.setup))
    throw new Error("Missing QV example");
  const availability = {
    hasMappingAnalysis: false,
    previewPrioritizationAnalysis: createSamplePrioritizationAnalysis,
  };
  expect(hasSwitchableClosedResult({ ...availability, conversation })).toBe(
    true,
  );
  // The report distinguishes a published zero-ballot result from no tally.
  expect(
    hasSwitchableClosedResult({
      conversation,
      hasMappingAnalysis: false,
      previewPrioritizationAnalysis: () => ({
        method: "qv",
        allowOpposition: true,
        tally: { participantCount: 0, rows: [] },
        rankingOptions: rawRankingOptions(),
        survey: [],
      }),
    }),
  ).toBe(true);
  // Keeping the original IDs does not transfer the votes to rewritten content.
  expect(
    hasSwitchableClosedResult({
      ...availability,
      conversation: {
        ...conversation,
        setup: {
          ...conversation.setup,
          seedStatements: conversation.setup.seedStatements.map(
            (item, index) =>
              index === 0 ? { content: "A different proposal" } : item,
          ),
        },
      },
    }),
  ).toBe(false);
});

test("the personal QV ranking uses signed votes, shares tied ranks and omits unallocated statements", () => {
  const rows = [-3, 0, 2, 2].map((votes, index) => ({
    id: String(index),
    content: `Statement ${index}`,
    votes,
  }));
  expect(
    personalQvRanking(rows).map(({ id, rank, netUnits }) => [
      id,
      rank,
      netUnits,
    ]),
  ).toEqual([
    ["2", 1, 2],
    ["3", 1, 2],
    ["0", 3, -3],
  ]);
});
