import { expect, test, vi } from "vitest";

import * as m from "#lib/paraglide/messages.js";

import {
  planQvItems,
  reviewPrioritizationSetup,
} from "./published-prioritization-review.js";

const qv = {
  projectSlugId: "project",
  conversationSlugId: "activity",
  conversationTitle: "Park",
  conversationBody: "<p>Open space</p>",
  sourceVersion: "activity2",
  allowOpposition: false,
  isClosed: false,
  surveyConfig: null,
};

test("closure during Review locks comparison additions and edits but keeps removals and submission repairs", () => {
  const undo = vi.fn();
  const review = reviewPrioritizationSetup({
    setup: {
      kind: "comparisons",
      projectSlugId: "project",
      conversationTitle: "Park",
      sourceVersion: "activity",
      titleEditing: "allowed",
      comparisonMethod: "bws",
      participantStatements: { supported: true, enabled: false },
      canChangeParticipantStatements: true,
      canManageSeedItems: true,
      isClosed: true,
      seedItems: [
        {
          itemSlugId: "a",
          content: "A",
          sourceVersion: "a1",
          wordingRanked: false,
        },
        {
          itemSlugId: "b",
          content: "B",
          sourceVersion: "b1",
          wordingRanked: true,
        },
      ],
    },
    policy: { original: false, mine: true },
    plan: {
      items: [
        { id: "a", original: "A", mine: "Edited A" },
        { id: "b", original: "B", mine: undefined },
        { id: "c", original: undefined, mine: "Added C" },
      ],
    },
    undo,
  });
  if (review.kind !== "conflict") throw new Error("Missing closure lock");
  const mineUnavailable = m.authoring_closed_content();
  expect(review.conflicts).toMatchObject([
    { key: "item:a", mine: "Edited A", mineUnavailable },
    { key: "item:c", mine: "Added C", mineUnavailable },
  ]);
  expect(
    review.resolve(
      new Map([
        ["item:a", "current"],
        ["item:c", "mine"],
      ]),
    ).kind,
  ).toBe("conflict");
  const resolved = review.resolve(
    new Map([
      ["item:a", "current"],
      ["item:c", "current"],
    ]),
  );
  expect(resolved).toMatchObject({
    kind: "ready",
    change: {
      setup: {
        changes: [
          { action: "set_policy", enabled: true, expectedEnabled: false },
          { action: "remove", itemSlugId: "b", sourceVersion: "b1" },
        ],
      },
    },
  });
  expect(undo).not.toHaveBeenCalled();
});

test("a new ranking locks wording without preventing an independent ranked statement removal", () => {
  const undo = vi.fn();
  const review = reviewPrioritizationSetup({
    setup: {
      kind: "comparisons",
      projectSlugId: "project",
      conversationTitle: "Park",
      conversationBody: "<p>Concurrent description</p>",
      sourceVersion: "activity",
      titleEditing: "allowed",
      comparisonMethod: "pairwise",
      participantStatements: { supported: true, enabled: false },
      canChangeParticipantStatements: true,
      canManageSeedItems: true,
      isClosed: false,
      seedItems: [
        {
          itemSlugId: "a",
          content: "A",
          sourceVersion: "a1",
          wordingRanked: true,
        },
        {
          itemSlugId: "b",
          content: "B",
          sourceVersion: "b2",
          wordingRanked: true,
        },
      ],
    },
    title: { original: "Park", mine: "Green spaces" },
    plan: {
      items: [
        { id: "a", original: "A", mine: "New A" },
        { id: "b", original: "B", mine: undefined },
      ],
    },
    undo,
  });
  if (review.kind !== "conflict") throw new Error("Missing participation lock");
  expect(review.conflicts).toMatchObject([{ key: "item:a" }]);
  expect(review.conflicts[0].mineUnavailable).toBeTruthy();
  const resolved = review.resolve(new Map([["item:a", "current"]]));
  if (resolved.kind !== "ready") throw new Error("Missing removal");
  expect(resolved.change.setup).toEqual({
    content: {
      expectedSourceVersion: "activity",
      conversationTitle: "Green spaces",
      conversationBody: "<p>Concurrent description</p>",
    },
    changes: [{ action: "remove", itemSlugId: "b", sourceVersion: "b2" }],
  });
  resolved.summary.find(({ key }) => key === "item:b")?.undo();
  expect(undo).toHaveBeenCalledWith({
    id: "b",
    original: "B",
    mine: undefined,
  });
});

test("QV order includes a concurrent insertion and a deletion declined during review, but excludes new server-assigned IDs", () => {
  const a = { slugId: "a", content: "A", sourceVersion: "a1" };
  const b = { slugId: "b", content: "B", sourceVersion: "b1" };
  const c = { slugId: "c", content: "C", sourceVersion: "c1" };
  const review = reviewPrioritizationSetup({
    setup: {
      ...qv,
      itemSet: {
        editing: { allowed: true },
        revision: 3,
        items: [
          a,
          { slugId: "x", content: "X", sourceVersion: "x1" },
          { ...b, content: "Changed B", sourceVersion: "b2" },
          c,
        ],
      },
    },
    body: { original: qv.conversationBody, mine: "" },
    plan: planQvItems({
      original: { editing: { allowed: true }, revision: 1, items: [a, b, c] },
      statements: [
        { id: "c", content: "C" },
        { id: "a", content: "A" },
        { id: "local", content: "Added" },
      ],
    }),
    undo: vi.fn(),
  });
  if (review.kind !== "conflict") throw new Error("Missing deletion conflict");
  const resolved = review.resolve(new Map([["item:b", "current"]]));
  if (resolved.kind !== "ready") throw new Error("Missing additions and order");
  expect(resolved.change.setup).toEqual({
    content: {
      conversationTitle: "Park",
      conversationBody: null,
      expectedSourceVersion: "activity2",
    },
    itemSet: {
      expectedRevision: 3,
      changes: [{ action: "add", content: { content: "Added" } }],
      order: ["c", "x", "b", "a"],
    },
  });
});

test("choosing a concurrent title retains the staged description even after the first QV ballot", () => {
  const undo = vi.fn();
  const review = reviewPrioritizationSetup({
    setup: {
      ...qv,
      conversationTitle: "Current",
      itemSet: {
        revision: 1,
        items: [],
        editing: { allowed: false, reason: "participation_started" },
      },
    },
    title: { original: "Park", mine: "My title" },
    body: { original: qv.conversationBody, mine: "<p>More trees</p>" },
    plan: { items: [] },
    undo,
  });
  if (review.kind !== "conflict") throw new Error("Missing title conflict");
  expect(review.conflicts).toMatchObject([
    { key: "title", current: "Current", mine: "My title" },
  ]);
  const resolved = review.resolve(new Map([["title", "current"]]));
  if (resolved.kind !== "ready") throw new Error("Missing description");
  expect(resolved.change.setup).toEqual({
    content: {
      conversationTitle: "Current",
      conversationBody: "<p>More trees</p>",
      expectedSourceVersion: "activity2",
    },
  });
  expect(resolved.summary).toMatchObject([
    { key: "body", before: "Open space", after: "More trees" },
  ]);
  resolved.summary[0].undo();
  expect(undo).toHaveBeenCalledWith("body");
});

test("a fresh moderation lock refuses the proposed title without discarding the staged wording", () => {
  const title = { original: "Park", mine: "Playground" };
  const review = reviewPrioritizationSetup({
    setup: {
      ...qv,
      itemSet: {
        revision: 2,
        items: [],
        editing: { allowed: false, reason: "not_allowed" },
      },
    },
    title,
    plan: { items: [] },
    undo: vi.fn(),
  });
  if (review.kind !== "conflict") throw new Error("Missing moderation lock");
  expect(review.conflicts[0].mineUnavailable).toBeTruthy();
  expect(review.resolve(new Map([["title", "mine"]])).kind).toBe("conflict");
  expect(review.resolve(new Map([["title", "current"]])).kind).toBe(
    "satisfied",
  );
});
