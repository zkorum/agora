import { expect, test } from "vitest";

import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
import {
  type DraftSettingsSnapshot,
  reviewStagedSettings,
  stageReviewedSettings,
} from "$state/agora/draft-settings.js";

import {
  rebaseComparison,
  rebaseQv,
  reviewComparisonEdit,
  reviewQvEdit,
} from "./prioritizing-draft-review.js";

const original = {
  draftSlugId: "d".repeat(22),
  projectManagementSlugId: "p".repeat(22),
  revision: 3,
  draftSeedItemSlugIds: ["a", "b", "c"],
  change: {
    conversationTitle: "Park",
    seedItems: ["A", "B", "C"],
    allowParticipantStatements: false,
  },
};

test("applying choices rebases the next Comparison save without restoring deleted IDs or losing concurrent items", () => {
  const current = {
    draft: {
      ...original,
      revision: 5,
      draftSeedItemSlugIds: ["a", "x", "c"],
      change: { ...original.change, seedItems: ["Theirs", "New", "C"] },
    },
  };
  const review = reviewComparisonEdit({
    current,
    edit: {
      original,
      patch: {
        method: "bws",
        statements: [
          { id: "c", content: "C" },
          { id: "b", content: "Deleted elsewhere" },
          { id: "a", content: "Mine" },
        ],
      },
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing row conflicts");
  const resolved = review.resolve(
    new Map([
      ["item:b", "current"],
      ["item:a", "mine"],
    ]),
  );
  if (resolved.kind !== "ready") throw new Error("Missing staged edits");
  const edit = rebaseComparison({ current, change: resolved.changes });
  expect(edit.patch.statements).toEqual([
    { id: "c", content: "C" },
    { id: "x", content: "New" },
    { id: "a", content: "Mine" },
  ]);
  const later = {
    ...current.draft,
    revision: 6,
    draftSeedItemSlugIds: ["a", "c"],
    change: { ...current.draft.change, seedItems: ["Theirs", "Edited"] },
  };
  expect(reviewComparisonEdit({ edit, current: { draft: later } })).toEqual({
    kind: "ready",
    expectedRevision: 6,
    changes: {
      comparisonMethod: "bws",
      items: [{ kind: "save", draftSeedItemSlugId: "a", content: "Mine" }],
      itemOrder: ["c", "a"],
    },
  });
});

test("QV Setup and Settings choices produce one patch and recheck both baselines before writing", () => {
  const baseline: DraftSettingsSnapshot = {
    draft: original,
    projectParticipationMode: "guest",
    defaults: {
      directoryVisibility: "listed",
      language: {
        additionalLanguageCodes: [],
        dynamicTranslationEnabled: false,
      },
      canConfigureEmailUpdates: true,
      emailUpdatesEnabled: false,
      hasContactEmail: true,
    },
    settings: {
      language: { languageSettingsSource: "project_inherited" },
      participation: { participationModeSettingsSource: "project_inherited" },
      conversationEmailUpdateEnabledOverride: null,
      isIndexed: true,
      surveyConfig: null,
    },
  };
  const draft = {
    ...original,
    change: {
      conversationTitle: "Park",
      conversationBody: "Original",
      allowOpposition: false,
      seedItems: original.change.seedItems,
    },
  };
  const current = {
    ...baseline,
    draft: {
      ...draft,
      revision: 6,
      change: { ...draft.change, conversationBody: "Updated" },
    },
    settings: {
      ...baseline.settings,
      conversationEmailUpdateEnabledOverride: false,
    },
  };
  const setup = reviewQvEdit({
    current,
    edit: rebaseQv({
      current: { draft },
      change: { conversationBody: null, allowOpposition: true },
    }),
  });
  const settings = reviewStagedSettings({
    current,
    kept: {
      baseline,
      preferences: {
        conversationEmailUpdateEnabledOverride: true,
        isIndexed: false,
      },
    },
  });
  const review = combineDraftReviews({ setup, settings });
  if (review.kind !== "conflict") throw new Error("Missing combined review");
  expect(review.resolve(new Map([["conversationBody", "mine"]])).kind).toBe(
    "conflict",
  );
  const resolved = review.resolve(
    new Map([
      ["conversationBody", "mine"],
      ["conversationEmailUpdateEnabledOverride", "current"],
    ]),
  );
  expect(resolved).toEqual({
    kind: "ready",
    expectedRevision: 6,
    changes: {
      change: { conversationBody: null, allowOpposition: true },
      settings: { isIndexed: false },
    },
  });
  if (
    resolved.kind !== "ready" ||
    !resolved.changes.change ||
    !resolved.changes.settings
  )
    throw new Error("Missing staged fields");
  const edit = rebaseQv({ current, change: resolved.changes.change });
  const kept = stageReviewedSettings({
    baseline: current,
    changes: resolved.changes.settings,
  });
  const later = {
    ...current,
    draft: {
      ...current.draft,
      revision: 7,
      change: { ...current.draft.change, conversationBody: "Even newer" },
    },
  };
  const rechecked = combineDraftReviews({
    setup: reviewQvEdit({ edit, current: later }),
    settings: reviewStagedSettings({ kept, current: later }),
  });
  expect(rechecked).toMatchObject({
    kind: "conflict",
    conflicts: [
      {
        key: "conversationBody",
        original: "Updated",
        current: "Even newer",
        mine: null,
      },
    ],
  });
});
