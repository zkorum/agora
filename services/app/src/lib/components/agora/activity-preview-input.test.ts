import { expect, test } from "vitest";

import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";

import { activityPreviewInput } from "./activity-preview-input.js";
import { previewVotingReportInput } from "./preview-report-input.js";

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

test.each([
  { id: "source", responseVisibility: "facilitators", visible: false },
  { id: "different-source", responseVisibility: "everyone", visible: false },
  { id: "source", responseVisibility: undefined, visible: false },
  { id: "source", responseVisibility: "everyone", visible: true },
] as const)(
  "projects response data only for its public source ($id, $responseVisibility)",
  ({ id, responseVisibility, visible }) => {
    const input = activityPreviewInput({
      settings,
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
      project,
      publicSourceResponses: [
        {
          isSeed: false,
          responseSlugId: "accepted",
          savedAt: "2026-12-11T00:00:00Z",
          answers: [{ fieldId: "prompt", value: "Public source copy" }],
        },
      ],
      closed: false,
      dir: "ltr",
      manualStatementCount: undefined,
      linkedSource: { id, responseVisibility, conversationType: "gathering" },
    });
    // Assert what is actually handed to the iframe, including any nested editor data.
    const snapshot = JSON.stringify(input);
    expect(snapshot).not.toContain("Rejected wording");
    expect(snapshot.includes("Seed answer")).toBe(visible);
    expect(snapshot.includes("Public source copy")).toBe(visible);
  },
);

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
