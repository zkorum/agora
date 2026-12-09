import { expect, it } from "vitest";

import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
import type { LinkedContribution } from "$logic/agora/linked-conversation.js";

import { createLocalParticipantGathering } from "./local-participant-gathering.js";

const fieldId = "e9c70301-399f-43e3-bb75-e38130e562be";
const sourceId = "source";
const answers = (value: string) => [{ fieldId, value }];

function amendment({
  visibility = "everyone",
  selection = "all",
  contributions = [],
}: {
  visibility?: "everyone" | "facilitators";
  selection?: "all" | "specific";
  contributions?: LinkedContribution[];
} = {}): CreatedProjectConversation {
  return {
    id: "amendment",
    projectSlug: "sample",
    createdAt: "2026-10-19T10:00:00Z",
    revision: 0,
    status: "open",
    seedIds: [],
    setup: {
      conversationType: "gathering",
      title: "Round two",
      description: "",
      allowNewResponses: false,
      responseVisibility: "everyone",
      responseFormat: [
        { fieldId, label: "Idea", required: true, characterLimit: 80 },
      ],
      seedGatheringResponses: [],
    },
    linkedSourceAtPublish: {
      id: sourceId,
      title: "Round one",
      conversationType: "gathering",
      status: "open",
      responseVisibility: visibility,
      contributions,
    },
    linkedConversation: {
      sourceId,
      selection,
      selectedIds: [],
      closeSourceOnPublish: false,
      reviews: [],
    },
  };
}

it("keeps an independent, editable copy only in the source author's session", () => {
  const author = createLocalParticipantGathering();
  author.save({ conversationId: sourceId, answers: answers("Original") });
  const original = author.savedResponse(sourceId);
  if (!original) throw new Error("Missing source response");
  const target = amendment({
    contributions: [
      {
        id: original.responseSlugId,
        isSeed: false,
        content: "Original",
        answers: answers("Original"),
      },
    ],
  });
  author.save({
    conversationId: sourceId,
    answers: answers("Later source edit"),
  });
  const copy = author.copiedResponse(target);
  expect(copy?.answers).toEqual(answers("Original"));
  expect(copy?.responseSlugId).not.toBe(
    author.savedResponse(sourceId)?.responseSlugId,
  );
  author.save({ conversationId: target.id, answers: answers("Revision") });
  expect(author.savedResponse(target.id)?.responseSlugId).toBe(
    copy?.responseSlugId,
  );
  expect(author.savedResponse(sourceId)?.answers).toEqual(
    answers("Later source edit"),
  );

  const nextSession = createLocalParticipantGathering();
  expect(nextSession.savedResponse(target.id)).toBeUndefined();
  expect(nextSession.copiedResponse(target)).toBeUndefined();
});

it("does not copy a response submitted after publication, even for an all-responses round", () => {
  const author = createLocalParticipantGathering();
  author.save({ conversationId: sourceId, answers: answers("Late response") });
  expect(author.copiedResponse(amendment())).toBeUndefined();
});

it("does not import an unselected response or copy private text into a public round", () => {
  const author = createLocalParticipantGathering();
  author.save({ conversationId: sourceId, answers: answers("Private") });
  const original = author.savedResponse(sourceId);
  if (!original) throw new Error("Missing source response");
  const contributions = [
    {
      id: original.responseSlugId,
      isSeed: false,
      content: "Private",
      answers: answers("Private"),
    },
  ];
  for (const target of [
    amendment({ contributions, selection: "specific" }),
    amendment({ contributions, visibility: "facilitators" }),
  ]) {
    expect(author.copiedResponse(target)).toBeUndefined();
  }
});
