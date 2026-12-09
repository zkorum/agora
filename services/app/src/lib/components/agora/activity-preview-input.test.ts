import { expect, test } from "vitest";

import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";

import { activityPreviewInput } from "./activity-preview-input.js";

const project: ParticipantProject = {
  projectSlug: "garden",
  projectTitle: "Garden",
  body: "",
  contentLocalizations: [],
  directoryVisibility: "unlisted",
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
      setup: undefined,
      closed: false,
      dir: "ltr",
      manualStatementCount: undefined,
      linkedSource: { id, responseVisibility, conversationType: "gathering" },
    });
    // Assert what is actually handed to the iframe, including any nested editor data.
    const snapshot = JSON.stringify(input);
    expect(snapshot).not.toContain("Rejected wording");
    expect(snapshot.includes("Seed answer")).toBe(visible);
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
    setup: undefined,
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
