import { expect, test } from "vitest";

import { participantProject } from "../participant-project.js";
import { participantPreviewData } from "./participant-preview.js";
import { publicStarterSnapshot } from "./projects.js";
import { createPublicParticipantSample } from "./public-participant-sample.js";

test("each starter activity has a portable link that can itself be shared", () => {
  const starter = publicStarterSnapshot();
  const sample = createPublicParticipantSample();
  for (const activity of starter.conversations) {
    const destination = sample.destination({
      project: participantProject(starter.projects[0]),
      conversations: starter.conversations,
      conversationId: activity.id,
    });
    if (!destination || !("conversationId" in destination))
      throw new Error(`Missing link for ${activity.setup.title}`);
    const recipient = sample.preview.conversations.find(
      (row) => row.id === destination.conversationId,
    );
    expect(recipient?.setup.title).toBe(activity.setup.title);
    expect(
      sample.destination({
        ...sample.preview,
        conversationId: destination.conversationId,
      }),
    ).toEqual(destination);
  }
});

test("the public project link is available only in the shipped activity order", () => {
  const starter = publicStarterSnapshot();
  const sample = createPublicParticipantSample();
  const project = participantProject(starter.projects[0]);
  expect(
    sample.destination({ project, conversations: starter.conversations }),
  ).toEqual({ projectSlug: sample.preview.project.projectSlug });
  expect(
    sample.destination({
      project,
      conversations: starter.conversations.toReversed(),
    }),
  ).toBeUndefined();
});

test("editing a starter activity does not publish it or silently substitute the original project", () => {
  const sample = createPublicParticipantSample();
  const { preview } = sample;
  const conversations = publicStarterSnapshot().conversations.map((row) => ({
    ...row,
    setup: { ...row.setup, title: "Local edit" },
  }));
  expect(
    sample.destination({
      project: preview.project,
      conversations,
      conversationId: conversations[0].id,
    }),
  ).toBeUndefined();
  expect(
    sample.destination({ project: preview.project, conversations }),
  ).toBeUndefined();
});

test("forwarding a Live preview cannot substitute the stock Closing result", () => {
  const starter = publicStarterSnapshot();
  const ballot = starter.conversations.find(
    ({ setup }) =>
      setup.conversationType === "prioritizing" &&
      setup.prioritizationType === "qv",
  );
  if (!ballot) throw new Error("Missing sample ballot");
  const forwarded = participantPreviewData({
    project: participantProject(starter.projects[0]),
    conversations: [
      {
        ...ballot,
        revision: 1,
        settings: { ...ballot.settings, defaultResultInputMode: "live" },
        closedResultInputMode: "live",
      },
    ],
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  expect(forwarded.conversations[0]).toMatchObject({
    closedResultInputMode: "live",
  });
  expect(forwarded.conversations[0]?.settings).not.toHaveProperty(
    "defaultResultInputMode",
  );
  expect(
    createPublicParticipantSample().destination({
      ...forwarded,
      conversationId: ballot.id,
    }),
  ).toBeUndefined();
});

test("a portable link cannot replace a comparison statement's author", () => {
  const starter = publicStarterSnapshot();
  const comparison = starter.conversations.find(
    ({ setup }) => "comparisonMethod" in setup,
  );
  if (!comparison) throw new Error("Missing sample comparison");
  const forwarded = participantPreviewData({
    project: participantProject(starter.projects[0]),
    conversations: [
      {
        ...comparison,
        publicComparisonItemAuthors: {
          ...comparison.publicComparisonItemAuthors,
          [comparison.seedIds[0]]: {
            username: "library_friend",
            createdAt: comparison.createdAt,
          },
        },
      },
    ],
    hasSampleAnalysis: () => false,
    gatheringResponses: () => [],
  });
  expect(
    createPublicParticipantSample().destination({
      ...forwarded,
      conversationId: comparison.id,
    }),
  ).toBeUndefined();
});
