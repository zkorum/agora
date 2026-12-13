import { expect, it, vi } from "vitest";

import type { PublishedMappingSetup } from "#lib/api/published-mapping-setup.js";

import { reviewPublishedMapping } from "./published-mapping-review.js";

const current: PublishedMappingSetup = {
  projectManagementSlugId: "mEiwYH9VbYEe31_jj56vvA",
  conversationTitle: "Neighborhood",
  conversationBody: "<p>Library <strong>and school</strong></p>",
  titleEditing: "allowed",
  sourceVersion: "e6a558a1-656f-4352-bcff-7d37e9d68002",
  isClosed: false,
  votingPresentation: "list",
  participantStatements: { supported: true, enabled: true },
  preferredOpinionGroupCount: 3,
  aiLabelingEnabled: false,
  canRequestSeedSuggestions: false,
  seedOpinions: [
    {
      slugId: "seedTree",
      content: "<p>Plant more trees</p>",
      sourceVersion: "0f600a5d-e8f1-45d3-bc55-66847133801f",
      editing: { allowed: true },
    },
  ],
};

it("keeps the current body when choosing a new title and uses the reviewed content version", () => {
  const undo = vi.fn();
  const review = reviewPublishedMapping({
    current,
    undo,
    proposal: {
      title: { expected: "Neighborhood", value: "Town planning" },
      description: { expected: "<p>Library</p>", value: "" },
      preferredOpinionGroupCount: { expected: 2, value: null },
      changes: [],
      additions: [],
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing conflict");
  expect(review.conflicts).toMatchObject([
    { key: "description", original: "Library", current: "Library and school" },
    { key: "preferredOpinionGroupCount" },
  ]);
  const result = review.resolve(
    new Map([
      ["description", "current"],
      ["preferredOpinionGroupCount", "mine"],
    ]),
  );
  if (result.kind !== "ready") throw new Error("Missing resolved changes");
  expect(result.change.setup).toEqual({
    conversationTitle: "Town planning",
    description: {
      expectedSourceVersion: current.sourceVersion,
      conversationBody: current.conversationBody,
    },
    preferredOpinionGroupCount: { expected: 3, value: null },
  });
  expect(undo).not.toHaveBeenCalled();
  result.summary.find((row) => row.key === "title")?.undo();
  expect(undo).toHaveBeenCalledExactlyOnceWith("title");
});

it("omits converged settings and applies Mine to the reviewed seed version only", () => {
  const seed = current.seedOpinions[0];
  const review = reviewPublishedMapping({
    current: { ...current, participantStatements: { supported: false } },
    proposal: {
      votingPresentation: { expected: "one_at_a_time", value: "list" },
      aiLabelingEnabled: { expected: true, value: false },
      allowParticipantStatements: { expected: true, value: false },
      changes: [
        {
          slugId: seed.slugId,
          original: "<p>Shade</p>",
          action: "edit",
          content: "<p>More oak trees</p>",
        },
      ],
      additions: [],
    },
    undo: vi.fn(),
  });
  if (review.kind !== "conflict") throw new Error("Missing conflict");
  expect(review.conflicts).toMatchObject([
    { key: "allowParticipantStatements" },
    { key: `seed:${seed.slugId}`, current: "Plant more trees" },
  ]);
  expect(review.conflicts[0].mineUnavailable).toBeTruthy();
  const result = review.resolve(
    new Map([
      ["allowParticipantStatements", "current"],
      [`seed:${seed.slugId}`, "mine"],
    ]),
  );
  if (result.kind !== "ready") throw new Error("Missing seed change");
  expect(result.change.setup).toStrictEqual({
    seedOpinionChanges: [
      {
        action: "edit",
        slugId: seed.slugId,
        sourceVersion: seed.sourceVersion,
        content: "<p>More oak trees</p>",
      },
    ],
  });
});

it.each(["removed", "voted", "closed"] as const)(
  "never rewords a %s seed; an independent body clear survives choosing current",
  (reason) => {
    const seed = current.seedOpinions[0];
    const review = reviewPublishedMapping({
      current: {
        ...current,
        isClosed: reason === "closed",
        seedOpinions:
          reason === "removed"
            ? []
            : [
                {
                  ...seed,
                  editing:
                    reason === "voted"
                      ? { allowed: false, reason: "has_votes" }
                      : seed.editing,
                },
              ],
      },
      proposal: {
        description: { expected: current.conversationBody ?? "", value: "" },
        changes: [
          {
            slugId: seed.slugId,
            original: seed.content,
            action: "edit",
            content: "<p>My wording</p>",
          },
        ],
        additions: [],
      },
      undo: vi.fn(),
    });
    if (review.kind !== "conflict") throw new Error("Missing conflict");
    const [conflict] = review.conflicts;
    expect(conflict.mineUnavailable).toBeTruthy();
    expect(conflict.mine).toBe("My wording");
    expect(review.resolve(new Map([[conflict.key, "mine"]])).kind).toBe(
      "conflict",
    );
    const result = review.resolve(new Map([[conflict.key, "current"]]));
    if (result.kind !== "ready") throw new Error("Missing description change");
    expect(result.change.setup).toEqual({
      description: {
        expectedSourceVersion: current.sourceVersion,
        conversationBody: null,
      },
    });
  },
);

it("checks duplicate wording against the chosen removals, not the pre-review set", () => {
  const seed = current.seedOpinions[0];
  const undo = vi.fn();
  const review = reviewPublishedMapping({
    current,
    proposal: {
      changes: [
        { slugId: seed.slugId, original: "<p>Shade</p>", action: "delete" },
      ],
      additions: [{ id: "local", content: "<p>Plant more trees</p>" }],
    },
    undo,
  });
  if (review.kind !== "conflict") throw new Error("Missing competing wording");
  const key = review.conflicts[0].key;
  expect(review.resolve(new Map([[key, "current"]])).kind).toBe("blocked");
  const result = review.resolve(new Map([[key, "mine"]]));
  if (result.kind !== "ready") throw new Error("Missing deletion");
  expect(result.change.setup).toEqual({
    seedOpinionChanges: [
      {
        action: "delete",
        slugId: seed.slugId,
        sourceVersion: seed.sourceVersion,
      },
    ],
    newSeedOpinionList: ["<p>Plant more trees</p>"],
  });
  result.summary[1].undo();
  expect(undo).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: "local" }),
  );
});
