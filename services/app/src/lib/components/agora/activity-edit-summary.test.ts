import { expect, test } from "vitest";

import * as m from "#lib/paraglide/messages.js";
import type {
  RankingConfig,
  RankingSource,
} from "$logic/agora/plural-voting.js";

import { rankingEditSummary } from "./activity-edit-summary.js";

test("replacing one ranking source with another shows both names even when the count stays the same", () => {
  const first: RankingSource = {
    kind: "mapping",
    conversationId: crypto.randomUUID(),
  };
  const second: RankingSource = {
    kind: "mapping",
    conversationId: crypto.randomUUID(),
  };
  const option = {
    id: crypto.randomUUID(),
    label: "Local priorities",
    sources: [first],
  };
  const previous: RankingConfig = {
    enabled: true,
    options: [option],
    defaultOptionId: option.id,
  };
  const sourceChoices = [
    { source: first, title: "School routes" },
    { source: second, title: "Market access" },
  ];
  const next = { ...previous, options: [{ ...option, sources: [second] }] };
  const rows = rankingEditSummary({ previous, next, sourceChoices });
  expect(rows).toHaveLength(1);
  expect(rows[0].detail).toContain(
    m.activity_edit_added({ items: "Market access" }),
  );
  expect(rows[0].detail).toContain(
    m.activity_edit_removed({ items: "School routes" }),
  );
  expect(
    rankingEditSummary({
      previous: next,
      next: structuredClone(next),
      sourceChoices,
    }),
  ).toEqual([]);
});
