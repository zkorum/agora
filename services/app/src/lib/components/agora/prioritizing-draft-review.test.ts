import { expect, test } from "vitest";

import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
import {
  type DraftSettingsSnapshot,
  reviewStagedSettings,
  stageReviewedSettings,
} from "$state/agora/draft-settings.js";

import {
  draftParticipation,
  rebasePrioritizing,
  reviewPrioritizingEdit,
} from "./prioritizing-draft-review.js";

const original = {
  draftSlugId: "d".repeat(7),
  projectSlugId: "p".repeat(7),
  revision: 3,
  draftSeedItemSlugIds: ["a", "b", "c"],
  change: {
    conversationTitle: "Park",
    seedItems: ["A", "B", "C"],
    allowParticipantStatements: false,
    communityResultsVisibility: "everyone" as const,
  },
};

test("a visibility conflict survives a method switch and rebases against the latest revision", () => {
  const current = {
    draft: {
      ...original,
      revision: 4,
      change: {
        ...original.change,
        communityResultsVisibility: "while_closed" as const,
      },
    },
  };
  const review = reviewPrioritizingEdit({
    edit: {
      original,
      patch: { method: "qv", communityResultsVisibility: "facilitators_only" },
    },
    current,
  });
  if (review.kind !== "conflict")
    throw new Error("Missing visibility conflict");
  const resolved = review.resolve(
    new Map([["communityResultsVisibility", "mine"]]),
  );
  if (resolved.kind !== "ready") throw new Error("Missing reviewed patch");
  const edit = rebasePrioritizing({ current, change: resolved.changes });
  expect(reviewPrioritizingEdit({ current, edit })).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: {
      switchTo: "qv",
      communityResultsVisibility: "facilitators_only",
    },
  });
});

test("a staged QV switch keeps shared edits and item identities in one revision", () => {
  const patch = {
    method: "qv" as const,
    title: "New park",
    descriptionHtml: "<p>Choose trees</p>",
    allowParticipantStatements: true,
    allowOpposition: false,
    statements: [
      { id: "c", content: "C" },
      { id: "a", content: "Updated" },
      { id: "b", content: "B" },
    ],
  };
  const current = { draft: original };
  const review = reviewPrioritizingEdit({ edit: { original, patch }, current });
  expect(review).toEqual({
    kind: "ready",
    expectedRevision: 3,
    changes: {
      switchTo: "qv",
      communityResultsVisibility: "while_closed",
      conversationTitle: "New park",
      conversationBody: "<p>Choose trees</p>",
      allowOpposition: false,
      items: [{ kind: "save", draftSeedItemSlugId: "a", content: "Updated" }],
      itemOrder: ["c", "a", "b"],
    },
  });
  if (review.kind !== "ready") throw new Error("Missing switch");
  const staged = rebasePrioritizing({ current, change: review.changes });
  expect(staged.original).toEqual(original);
  expect(staged.patch.statements).toEqual(patch.statements);
  expect(
    draftParticipation({ change: original.change, patch: staged.patch }),
  ).toEqual({
    kind: "prioritizing",
    method: "qv",
    allowOpposition: false,
    allowParticipantStatements: false,
  });
});

test("a QV to comparison switch can resolve a competing method without losing shared edits", () => {
  const source = {
    ...original,
    change: {
      conversationTitle: "Park",
      seedItems: ["A", "B", "C"],
      allowOpposition: true,
      communityResultsVisibility: "while_closed" as const,
    },
  };
  const edit = {
    original: source,
    patch: {
      title: "Updated",
      method: "pairwise" as const,
      allowOpposition: false,
    },
  };
  expect(reviewPrioritizingEdit({ edit, current: { draft: source } })).toEqual({
    kind: "ready",
    expectedRevision: 3,
    changes: {
      switchTo: "pairwise",
      conversationTitle: "Updated",
      communityResultsVisibility: "while_closed",
    },
  });
  const review = reviewPrioritizingEdit({
    edit,
    current: {
      draft: {
        ...original,
        revision: 4,
        change: { ...original.change, comparisonMethod: "bws" },
      },
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing method conflict");
  expect(review.resolve(new Map([["comparisonMethod", "current"]]))).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: { conversationTitle: "Updated" },
  });
  expect(review.resolve(new Map([["comparisonMethod", "mine"]]))).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: { comparisonMethod: "pairwise", conversationTitle: "Updated" },
  });
});

test.each(["pairwise", "bws"] as const)(
  "keeping %s over a concurrent QV switch also resolves the submission policy",
  (method) => {
    const review = reviewPrioritizingEdit({
      edit: {
        original: {
          ...original,
          change: { ...original.change, comparisonMethod: "pairwise" },
        },
        patch: {
          method,
          allowParticipantStatements: true,
          title: "Garden",
        },
      },
      current: {
        draft: {
          ...original,
          revision: 4,
          change: {
            conversationTitle: "Park",
            seedItems: original.change.seedItems,
            allowOpposition: true,
            communityResultsVisibility: "while_closed" as const,
          },
        },
      },
    });
    if (review.kind !== "conflict") throw new Error("Missing method conflict");
    expect(review.resolve(new Map([["comparisonMethod", "mine"]]))).toEqual({
      kind: "ready",
      expectedRevision: 4,
      changes: {
        conversationTitle: "Garden",
        switchTo: method,
        communityResultsVisibility: "while_closed",
        allowParticipantStatements: true,
      },
    });
    expect(review.resolve(new Map([["comparisonMethod", "current"]]))).toEqual({
      kind: "ready",
      expectedRevision: 4,
      changes: { conversationTitle: "Garden" },
    });
  },
);

test("applying choices rebases the next Comparison save without restoring deleted IDs or losing concurrent items", () => {
  const current = {
    draft: {
      ...original,
      revision: 5,
      draftSeedItemSlugIds: ["a", "x", "c"],
      change: { ...original.change, seedItems: ["Theirs", "New", "C"] },
    },
  };
  const review = reviewPrioritizingEdit({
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
  const edit = rebasePrioritizing({ current, change: resolved.changes });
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
  expect(reviewPrioritizingEdit({ edit, current: { draft: later } })).toEqual({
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
      preModerationEnabled: false,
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
      communityResultsVisibility: "while_closed" as const,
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
  const setup = reviewPrioritizingEdit({
    current,
    edit: rebasePrioritizing({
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
  const edit = rebasePrioritizing({ current, change: resolved.changes.change });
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
    setup: reviewPrioritizingEdit({ edit, current: later }),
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
