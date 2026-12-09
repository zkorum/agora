import { expect, test } from "vitest";

import {
  hasUniqueRankingSources,
  pluralVotingMappingIds,
  rankingConfigSchema,
  type RankingSource,
} from "./plural-voting.js";

test("ranking source sets ignore order and versions, but distinguish survey scopes", () => {
  const questionId = crypto.randomUUID();
  const project = { kind: "projectSurvey" as const, questionId, version: 1 };
  const mapping = {
    kind: "mapping" as const,
    conversationId: crypto.randomUUID(),
  };
  const distinct = (sources: RankingSource[]) =>
    hasUniqueRankingSources({
      enabled: true,
      defaultOptionId: "raw",
      options: [
        {
          id: crypto.randomUUID(),
          label: "Original",
          sources: [project, mapping],
        },
        { id: crypto.randomUUID(), label: "Another name", sources },
      ],
    });
  expect(distinct([mapping, { ...project, version: 2 }])).toBe(false);
  expect(distinct([mapping, { ...project, kind: "activitySurvey" }])).toBe(
    true,
  );
  expect(distinct([project])).toBe(true);
});

test("a retained survey pin cannot close a formerly linked Mapping", () => {
  const linkedSourceId = crypto.randomUUID();
  const survey = {
    kind: "linkedMappingSurvey",
    conversationId: linkedSourceId,
    questionId: crypto.randomUUID(),
    version: 1,
  } satisfies RankingSource;
  const config = rankingConfigSchema.parse({
    defaultOptionId: "raw",
    options: [
      {
        id: crypto.randomUUID(),
        label: "Local groups",
        sources: [survey, { ...survey, conversationId: crypto.randomUUID() }],
      },
    ],
  });
  expect(pluralVotingMappingIds({ config, linkedSourceId })).toEqual([
    linkedSourceId,
  ]);
  expect(pluralVotingMappingIds({ config })).toEqual([]);
});

test("legacy configs infer enablement; an explicit switch survives a round trip independently of options", () => {
  const option = {
    id: crypto.randomUUID(),
    label: "Places",
    sources: [{ kind: "mapping", conversationId: crypto.randomUUID() }],
  };
  const legacy = { defaultOptionId: option.id, options: [option] };
  expect(rankingConfigSchema.parse(legacy).enabled).toBe(true);
  expect(
    rankingConfigSchema.parse({ defaultOptionId: "raw", options: [] }).enabled,
  ).toBe(false);
  for (const enabled of [false, true]) {
    expect(rankingConfigSchema.parse({ ...legacy, enabled })).toEqual({
      ...legacy,
      enabled,
    });
    expect(
      rankingConfigSchema.parse({
        defaultOptionId: "raw",
        options: [],
        enabled,
      }).enabled,
    ).toBe(enabled);
  }
});
