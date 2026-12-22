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
  draftSlugId: "map_001",
  projectSlugId: "mEiwYH9",
  revision: 4,
  conversationTitle: "Streets",
  conversationBody: "<p>Choose streets</p>",
  votingPresentation: "list",
  allowParticipantStatements: true,
  aiLabelingEnabled: true,
  preferredOpinionGroupCount: 3,
  communityResultsVisibility: "everyone",
  seedOpinions: [
    { draftSeedSlugId: first, content: "<p>Park</p>" },
    { draftSeedSlugId: second, content: "<p>School</p>" },
  ],
};

it("reviews Mapping settings independently, preserving automatic groups and disabled switches", () => {
  const patch = {
    votingPresentation: "one_at_a_time",
    allowParticipantStatements: false,
    aiLabelingEnabled: false,
    preferredOpinionGroupCount: null,
    communityResultsVisibility: "facilitators_only",
  } as const;
  const stage = stageMappingDraft({ original, changes: undefined, patch });
  if (stage?.state !== "editing") throw new Error("Missing staged settings");
  expect(mappingDraftWithChanges(stage)).toMatchObject(patch);
  const review = reviewMappingDraft({
    original: { draft: original },
    current: {
      draft: {
        ...original,
        revision: 5,
        preferredOpinionGroupCount: 4,
        communityResultsVisibility: "while_closed",
      },
    },
    mine: stage.changes,
  });
  if (review.kind !== "conflict") throw new Error("Missing settings conflicts");
  expect(
    review.resolve(
      new Map([
        ["preferredOpinionGroupCount", "mine"],
        ["communityResultsVisibility", "current"],
      ]),
    ),
  ).toEqual({
    kind: "ready",
    expectedRevision: 5,
    changes: {
      votingPresentation: "one_at_a_time",
      allowParticipantStatements: false,
      aiLabelingEnabled: false,
      preferredOpinionGroupCount: null,
    },
  });
});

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
