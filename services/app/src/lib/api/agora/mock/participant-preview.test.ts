import { expect, test } from "vitest";

import {
  type CreatedProjectConversation,
  createdProjectConversationSchema,
} from "../conversation-setup.js";
import type { ParticipantProject } from "../participant-project.js";
import { participantPreviewData, readPreview } from "./participant-preview.js";
import {
  sampleGatheringResponses,
  sampleGatheringSetup,
} from "./sample-gathering-activity.js";
import { samplePrioritizationActivities } from "./sample-prioritization-activities.js";

const project: ParticipantProject = {
  projectSlug: "local-project",
  projectTitle: "Local",
  body: "",
  contentLocalizations: [],
  credits: [],
  directoryVisibility: "unlisted",
  authentication: "guest",
};

test("sharing a Raw-only activity does not distribute its disabled facilitator rankings", () => {
  const starter = samplePrioritizationActivities({
    projectSlug: project.projectSlug,
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).find((row) => row.sampleQvCapture);
  if (
    !starter ||
    !("seedStatements" in starter.setup) ||
    !starter.setup.rankingConfig
  )
    throw new Error("Missing sample ranking");
  const setup = starter.setup;
  const config = starter.setup.rankingConfig;
  const share = (enabled: boolean) =>
    participantPreviewData({
      project,
      conversations: [
        {
          ...starter,
          setup: { ...setup, rankingConfig: { ...config, enabled } },
        },
      ],
      hasSampleAnalysis: () => false,
      gatheringResponses: () => [],
    });
  expect(JSON.stringify(share(false))).not.toContain(config.defaultOptionId);
  expect(share(true).conversations[0].setup).toMatchObject({
    rankingConfig: config,
  });
});

test("a prioritization preview carries public bylines only for visible items", () => {
  const author = { username: "library_friend", internalNote: "review only" };
  const ballot = createdProjectConversationSchema.parse({
    projectSlug: project.projectSlug,
    id: crypto.randomUUID(),
    createdAt: "2026-10-19T10:00:00Z",
    revision: 1,
    status: "open",
    setup: {
      conversationType: "prioritizing",
      prioritizationType: "qv",
      title: "Budget",
      description: "",
      allowOpposition: true,
      seedStatements: [{ content: "Library" }, { content: "Park" }],
    },
    seedIds: ["library", "park"],
    publicQvItemAuthors: {
      library: author,
      removed: { username: "not_public" },
    },
  });
  expect(ballot).not.toHaveProperty("publicQvItemAuthors");
  const comparison: CreatedProjectConversation = {
    ...ballot,
    id: crypto.randomUUID(),
    setup: {
      conversationType: "prioritizing",
      prioritizationType: "comparisons",
      title: "Budget",
      description: "",
      comparisonMethod: "pairwise",
      allowParticipantStatements: true,
      seedOpinions: ["Library", "Park"],
    },
    publicComparisonItemAuthors: {
      park: { ...author, createdAt: "2026-10-19T10:00:00Z" },
      removed: { username: "not_public" },
    },
  };
  const { conversations } = participantPreviewData({
    project,
    conversations: [
      ballot,
      comparison,
      {
        ...comparison,
        id: crypto.randomUUID(),
        settings: { isIndexed: false },
      },
      {
        ...comparison,
        id: crypto.randomUUID(),
        linkedConversation: {
          sourceId: crypto.randomUUID(),
          selection: "all",
          selectedIds: [],
          reviews: [],
          closeSourceOnPublish: false,
        },
      },
    ],
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  expect(conversations[0]).not.toHaveProperty("publicQvItemAuthors");
  expect(conversations[0]).not.toHaveProperty("publicComparisonItemAuthors");
  expect(conversations[1]).toHaveProperty("publicComparisonItemAuthors", {
    park: { username: "library_friend", createdAt: "2026-10-19T10:00:00Z" },
  });
  expect(conversations[2]).not.toHaveProperty("publicComparisonItemAuthors");
  expect(conversations[3]).not.toHaveProperty("publicComparisonItemAuthors");
});

test("only legacy saved previews restore missing Riverside comparison bylines", async () => {
  const createdAt = "2026-10-19T10:00:00Z";
  const starter = samplePrioritizationActivities({
    projectSlug: project.projectSlug,
    createdAt,
    newId: () => crypto.randomUUID(),
  });
  const saved = participantPreviewData({
    project,
    conversations: starter.map((row) => ({
      ...row,
      publicComparisonItemAuthors: undefined,
    })),
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  async function load(version: number | undefined) {
    const preview = await readPreview({
      projectSlug: undefined,
      storage: {
        getItem: () => JSON.stringify({ ...saved, version }),
        setItem: () => {
          throw new Error("Reading a saved preview should not write");
        },
      },
    });
    const row = preview?.conversations.find(
      ({ setup }) => "comparisonMethod" in setup,
    );
    if (!row || !("seedIds" in row))
      throw new Error("Missing saved comparison");
    return row.publicComparisonItemAuthors?.[row.seedIds[0]];
  }
  expect(await load(undefined)).toEqual({
    username: "riverside_team",
    createdAt,
  });
  expect(await load(saved.version)).toBeUndefined();
});

test("the project preview shares public Gathering rows but not private rows, invitation content, or facilitator review notes", () => {
  const publicRound: CreatedProjectConversation = {
    projectSlug: project.projectSlug,
    id: crypto.randomUUID(),
    createdAt: "2026-10-19T10:00:00Z",
    revision: 1,
    status: "open",
    setup: sampleGatheringSetup,
    seedIds: ["seed"],
  };
  const privateRound: CreatedProjectConversation = {
    ...publicRound,
    id: crypto.randomUUID(),
    setup: {
      ...sampleGatheringSetup,
      responseVisibility: "facilitators",
      seedGatheringResponses: [[{ fieldId: "idea", value: "private seed" }]],
    },
    linkedConversation: {
      sourceId: publicRound.id,
      selection: "all",
      selectedIds: [],
      closeSourceOnPublish: true,
      reviews: [
        { id: "review", accepted: false, content: "private review note" },
      ],
    },
  };
  const invitedRound: CreatedProjectConversation = {
    ...publicRound,
    id: crypto.randomUUID(),
    settings: { isIndexed: false },
    setup: {
      ...sampleGatheringSetup,
      seedGatheringResponses: [
        [{ fieldId: "idea", value: "invitation-only content" }],
      ],
    },
  };
  const legacyLinkedRound: CreatedProjectConversation = {
    ...publicRound,
    id: crypto.randomUUID(),
    linkedConversation: privateRound.linkedConversation,
    setup: {
      ...sampleGatheringSetup,
      seedGatheringResponses: [
        [{ fieldId: "idea", value: "private source text" }],
      ],
    },
  };
  const preview = participantPreviewData({
    project,
    conversations: [publicRound, privateRound, invitedRound, legacyLinkedRound],
    hasSampleAnalysis: () => false,
    gatheringResponses({ id }) {
      expect(id).toBe(publicRound.id);
      return sampleGatheringResponses;
    },
  });
  expect(preview.conversations.at(0)).toMatchObject({
    setup: {
      seedGatheringResponses: sampleGatheringSetup.seedGatheringResponses,
    },
    copiedParticipantResponses: sampleGatheringResponses,
  });
  expect(preview.conversations).toHaveLength(4);
  expect(JSON.stringify(preview)).not.toMatch(
    /private seed|private review note|invitation-only content|private source text/,
  );
});

test("an older shared comparison gains its demo survey without restoring a survey removed from a current preview", async () => {
  const conversations = samplePrioritizationActivities({
    projectSlug: project.projectSlug,
    createdAt: "2026-10-19T10:00:00Z",
    newId: () => crypto.randomUUID(),
  }).filter(({ setup }) => "comparisonMethod" in setup);
  const preview = participantPreviewData({
    project,
    conversations: conversations.map((row) => ({
      ...row,
      settings: undefined,
    })),
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  async function load(version: number | undefined) {
    const saved = await readPreview({
      projectSlug: undefined,
      storage: {
        getItem: () => JSON.stringify({ ...preview, version }),
        setItem: () => {
          throw new Error("Unexpected preview write");
        },
      },
    });
    return saved?.conversations.map((row) =>
      "seedIds" in row ? row.settings?.activitySurvey : undefined,
    );
  }
  expect(await load(2)).toEqual(
    conversations.map((row) => row.settings?.activitySurvey),
  );
  expect(await load(preview.version)).toEqual([undefined, undefined]);
});

test("Mapping previews share only public history fields and withhold invitation-only history", () => {
  const history = [
    { id: "moderated", text: "Public statement", internalNote: "review only" },
  ];
  const mapping: CreatedProjectConversation = {
    projectSlug: project.projectSlug,
    id: crypto.randomUUID(),
    createdAt: "2026-10-19T10:00:00Z",
    revision: 1,
    status: "open",
    setup: {
      conversationType: "polis",
      title: "Mapping",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: ["Votable statement"],
    },
    seedIds: ["votable"],
    publicPolisModerationHistory: history,
  };
  const { conversations } = participantPreviewData({
    project,
    conversations: [
      mapping,
      { ...mapping, id: crypto.randomUUID(), settings: { isIndexed: false } },
    ],
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  expect(conversations[0]).toHaveProperty("publicPolisModerationHistory", [
    { id: "moderated", text: "Public statement" },
  ]);
  expect(conversations[1]).not.toHaveProperty("publicPolisModerationHistory");
  expect(
    createdProjectConversationSchema.safeParse(conversations[0]).success,
  ).toBe(true);
  for (const ids of [["moderated", "moderated"], ["votable"]]) {
    expect(
      createdProjectConversationSchema.safeParse({
        ...mapping,
        publicPolisModerationHistory: ids.map((id) => ({
          id,
          text: "Statement",
        })),
      }).success,
    ).toBe(false);
  }
});
