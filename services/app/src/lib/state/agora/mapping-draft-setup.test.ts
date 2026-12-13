import { expect, it } from "vitest";

import { reviewMappingDraft } from "$logic/agora/draft-edit-review.js";

import {
  type MappingDraft,
  mappingDraftWithChanges,
  stageMappingDraft,
} from "./mapping-draft-setup.js";

const first = "tR4eeOTjts8T-Yin-MockQ";
const second = "BafzgbPSpj6T8zu1KzsxoA";
const added = "xMV0M-yVJU0RynC5KgjroQ";
const original: MappingDraft = {
  draftSlugId: "shared_mapping_draft01",
  projectManagementSlugId: "mEiwYH9VbYEe31_jj56vvA",
  revision: 4,
  conversationTitle: "Streets",
  conversationBody: "<p>Choose streets</p>",
  seedOpinions: [
    { draftSeedSlugId: first, content: "<p>Park</p>" },
    { draftSeedSlugId: second, content: "<p>School</p>" },
  ],
};

it("stages one operation per stable seed, including edits to additions and undoing a new row", () => {
  const stage = stageMappingDraft({
    original,
    changes: {
      conversationBody: null,
      seeds: [
        {
          kind: "seedOpinion",
          draftSeedSlugId: first,
          content: "<p>Library</p>",
        },
        { kind: "removeSeedOpinion", draftSeedSlugId: second },
        { kind: "seedOpinion", draftSeedSlugId: added, content: "<p>Hall</p>" },
      ],
    },
    patch: {
      conversationTitle: "Places",
      seeds: [
        {
          kind: "seedOpinion",
          draftSeedSlugId: added,
          content: "<p>Town hall</p>",
        },
      ],
    },
  });
  if (stage?.state !== "editing") throw new Error("Missing staged edits");
  expect(mappingDraftWithChanges(stage)).toMatchObject({
    conversationTitle: "Places",
    conversationBody: undefined,
    seedOpinions: [
      { draftSeedSlugId: first, content: "<p>Library</p>" },
      { draftSeedSlugId: added, content: "<p>Town hall</p>" },
    ],
  });
  expect(
    stageMappingDraft({
      ...stage,
      patch: {
        conversationTitle: original.conversationTitle,
        conversationBody: original.conversationBody,
        seeds: [
          ...original.seedOpinions.map((seed) => ({
            kind: "seedOpinion" as const,
            ...seed,
          })),
          { kind: "removeSeedOpinion", draftSeedSlugId: added },
        ],
      },
    }),
  ).toBeUndefined();
});

it("preserves staged input when a fresh read retires its target, never converting it into an addition", () => {
  const stage = stageMappingDraft({
    original,
    changes: undefined,
    patch: {
      seeds: [
        {
          kind: "seedOpinion",
          draftSeedSlugId: first,
          content: "<p>My library</p>",
        },
      ],
    },
  });
  if (stage?.state !== "editing") throw new Error("Missing staged edits");
  const review = reviewMappingDraft({
    original: { draft: stage.original },
    current: {
      draft: {
        ...original,
        revision: 5,
        seedOpinions: original.seedOpinions.slice(1),
      },
    },
    mine: stage.changes,
  });
  expect(review).toMatchObject({
    kind: "conflict",
    conflicts: [{ mineUnavailable: "removed", mine: "<p>My library</p>" }],
  });
  expect(mappingDraftWithChanges(stage).seedOpinions[0].content).toBe(
    "<p>My library</p>",
  );
});
