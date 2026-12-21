import { expect, test, vi } from "vitest";

import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";

import { activityPreviewInput } from "./activity-preview-input.js";
import { mappingDraftPreviewInput } from "./mapping-draft-preview-input.js";
import { createPreviewAnalysisReads } from "./preview-analysis-reads.js";
import {
  type PreviewAnalysisInput,
  previewSurveyInput,
  previewVotingReportInput,
} from "./preview-report-input.js";

const project: ParticipantProject = {
  projectSlug: "garden",
  projectTitle: "Garden",
  authentication: "guest",
  credits: [],
};
const settings: ConversationEditorSettings = {
  title: "Gather suggestions",
  description: "",
  participation: {
    kind: "gathering",
    gatheringMode: "amend",
    allowNewResponses: true,
    responseVisibility: "everyone",
  },
  linkedConversation: {
    sourceId: "source",
    selection: "all",
    closeSourceOnPublish: false,
    selectedIds: [],
    reviews: [{ id: "omitted", accepted: false, content: "Rejected wording" }],
  },
};

const gathering = {
  settings,
  project,
  content: {
    format: [],
    statements: [],
    responses: [
      {
        id: "seed",
        answers: [{ fieldId: "prompt", value: "Seed answer" }],
      },
    ],
  },
  linkedSource: {
    id: "source",
    responseVisibility: "everyone",
    conversationType: "gathering",
  },
  manualStatementCount: undefined,
  closed: false,
  dir: "ltr",
} satisfies Parameters<typeof activityPreviewInput>[0];

test("Mapping practice uses staged participation and result settings instead of saved preview defaults", () => {
  const input = mappingDraftPreviewInput({
    draft: {
      kind: "draft",
      revision: 1,
      conversationTitle: "Park",
      seedOpinions: [],
      linkedSeedOpinions: ["A linked statement"],
      votingPresentation: "list",
      allowParticipantStatements: true,
      participationMode: "guest",
      emailUpdatesEnabled: false,
      project: {
        title: "Garden",
        preModerationEnabled: false,
        emailUpdatesEnabled: false,
        attributions: [],
      },
    },
    setup: {
      draftSlugId: "map_001",
      projectSlugId: "mEiwYH9",
      revision: 1,
      conversationTitle: "Park",
      seedOpinions: [],
      votingPresentation: "one_at_a_time",
      allowParticipantStatements: false,
      aiLabelingEnabled: false,
      preferredOpinionGroupCount: 4,
      communityResultsVisibility: "facilitators_only",
    },
    savedPreModerationOverride: undefined,
    dir: "ltr",
  });
  expect(input.activity).toMatchObject({
    participation: {
      kind: "polis",
      votingPresentation: "one_at_a_time",
      allowNewOpinions: false,
    },
    statements: [{ content: "A linked statement" }],
    preferredOpinionGroupCount: 4,
    restriction: "facilitators_only",
  });
});

test.each([
  { id: "source", responseVisibility: "facilitators", visible: false },
  { id: "different-source", responseVisibility: "everyone", visible: false },
  { id: "source", responseVisibility: undefined, visible: false },
  { id: "source", responseVisibility: "everyone", visible: true },
] as const)(
  "projects response data only for its public source ($id, $responseVisibility)",
  ({ id, responseVisibility, visible }) => {
    const input = activityPreviewInput({
      ...gathering,
      draftCollection: {
        visibility: "everyone",
        responses: [
          {
            isSeed: false,
            responseSlugId: "accepted",
            savedAt: "2026-12-11T00:00:00Z",
            answers: [{ fieldId: "prompt", value: "Public source copy" }],
          },
        ],
      },
      linkedSource: { ...gathering.linkedSource, id, responseVisibility },
    });
    // Assert what is actually handed to the iframe, including any nested editor data.
    const snapshot = JSON.stringify(input);
    expect(snapshot).not.toContain("Rejected wording");
    expect(input.activity.collection?.visibility).toBe(
      visible ? "everyone" : "facilitators_only",
    );
    expect(snapshot.includes("Seed answer")).toBe(visible);
    expect(snapshot.includes("Public source copy")).toBe(visible);
  },
);

test.each([
  {
    source: "draft",
    draftCollection: { visibility: "while_closed" },
    publishedRestriction: undefined,
  },
  {
    source: "published",
    draftCollection: undefined,
    publishedRestriction: "while_closed",
  },
] as const)(
  "$source Gathering withholds staged answers until close without reporting them as private",
  ({ draftCollection, publishedRestriction }) => {
    const input = activityPreviewInput({
      ...gathering,
      draftCollection,
      publishedRestriction,
    });
    expect(input.activity.collection).toEqual({ visibility: "while_closed" });
    expect(JSON.stringify(input)).not.toContain("Seed answer");
  },
);

test("an empty public Gathering is still visible", () => {
  const input = activityPreviewInput({
    ...gathering,
    content: { ...gathering.content, responses: [] },
    draftCollection: { visibility: "everyone", responses: [] },
  });
  expect(input.activity.collection).toEqual({
    visibility: "everyone",
    responses: [],
  });
});

test("checkpoint denial retires the timeline and a late frame cannot restore it", async () => {
  const current = previewVotingReportInput({
    kind: "comparisons",
    current: {
      kind: "report",
      method: "pairwise",
      isClosed: false,
      checkpoints: ["checkpt1", "checkpt2"].map((checkpointSlugId) => ({
        checkpointSlugId,
        createdAt: "2026-12-11T00:00:00Z",
        reasons: [],
      })),
    },
    survey: { kind: "unavailable", reason: "no_capture" },
  });
  if (current.kind !== "comparisons") throw new Error("Missing timeline");
  expect(JSON.stringify(current)).not.toContain("checkpt");
  const [first, second] = current.checkpoints;
  const late = Promise.withResolvers<PreviewAnalysisInput>();
  const reads = createPreviewAnalysisReads(async (id) => {
    if (id === undefined) return current;
    if (id === first.id) return late.promise;
    return { kind: "restricted", reason: "facilitators_only" };
  });
  await reads.load();
  const pending = reads.load(first.id);
  await reads.load(second.id);
  late.resolve({ kind: "checkpoint", frame: {} });
  await pending;
  expect(reads.voting).toEqual({
    kind: "restricted",
    reason: "facilitators_only",
  });
  expect(reads.checkpoint(first.id)).toBeUndefined();
});

test("Preview ignores a pre-moderation checkpoint that arrives during its replacement", async () => {
  const late = Promise.withResolvers<PreviewAnalysisInput>();
  const refreshed = Promise.withResolvers<PreviewAnalysisInput>();
  let invalidate: (() => void) | undefined;
  let requested = false;
  const reads = createPreviewAnalysisReads(async (id, retire) => {
    invalidate = retire;
    if (id === undefined)
      return {
        kind: "comparisons",
        current: undefined,
        hasSurvey: true,
        survey: { kind: "unavailable", reason: "no_capture" },
        checkpoints: [
          { id: "0", day: "2026-12-11", name: "First", reason: "First" },
        ],
      };
    if (requested) return refreshed.promise;
    requested = true;
    return late.promise;
  });
  await reads.load();
  const previous = reads.load("0");
  if (!invalidate) throw new Error("Missing invalidation callback");
  invalidate();
  await vi.waitFor(() => {
    expect(reads.voting?.kind).toBe("comparisons");
  });
  const next = reads.load("0");
  late.resolve({ kind: "checkpoint", frame: {} });
  await previous;
  expect(reads.checkpoint("0")).toBeUndefined();
  expect(reads.loading("0")).toBe(true);
  refreshed.resolve({
    kind: "checkpoint",
    frame: {
      survey: previewSurveyInput({ kind: "unavailable", reason: "no_capture" }),
    },
  });
  await next;
  expect(reads.checkpoint("0")?.survey).toEqual({
    kind: "unavailable",
    reason: "no_capture",
  });
});

test("voting previews receive report choices, not the editor's source pins", () => {
  const conversationId = crypto.randomUUID();
  const optionId = crypto.randomUUID();
  const input = activityPreviewInput({
    settings: {
      title: "Budget",
      description: "",
      participation: {
        kind: "prioritizing",
        method: "qv",
        allowParticipantStatements: false,
        allowOpposition: true,
        rankingConfig: {
          enabled: true,
          defaultOptionId: "raw",
          options: [
            {
              id: optionId,
              label: "Neighbourhoods",
              sources: [{ kind: "mapping", conversationId }],
            },
          ],
        },
      },
    },
    project,
    content: { format: [], statements: [], responses: [] },
    linkedSource: undefined,
    manualStatementCount: undefined,
    closed: false,
    dir: "ltr",
  });
  if (input.activity.kind !== "voting")
    throw new Error("Missing voting preview");
  expect(input.activity.rankingOptions?.plural).toEqual([
    {
      id: optionId,
      label: "Neighbourhoods",
      status: "notCalculated",
    },
  ]);
  expect(JSON.stringify(input)).not.toContain(conversationId);
});

test("the practice tally contains published scores and wording, not calculation and source identifiers", () => {
  const report = previewVotingReportInput({
    kind: "qv",
    results: {
      status: "ready",
      generation: 8,
      calculationId: "internal-calculation",
      capturedAt: "2026-12-11T00:00:00Z",
      participantCount: 14,
      items: [
        {
          itemSlugId: "item123",
          sourceVersion: "original-source",
          displayContent: {
            status: "available",
            sourceVersion: "original-source",
            mode: "original",
            translationControl: null,
            content: { content: "More community gardens" },
          },
          rank: 1,
          netUnits: 13,
          supportUnits: 17,
          oppositionUnits: 4,
          supportingParticipantCount: 9,
          opposingParticipantCount: 5,
        },
      ],
    },
    survey: { kind: "unavailable", reason: "no_capture" },
  });
  expect(report).toMatchObject({
    kind: "qv",
    results: {
      participantCount: 14,
      items: [{ content: "More community gardens", rank: 1, netUnits: 13 }],
    },
  });
  const snapshot = JSON.stringify(report);
  for (const id of ["internal-calculation", "original-source", "item123"])
    expect(snapshot).not.toContain(id);
});
