import { expect, test } from "vitest";

import * as m from "#lib/paraglide/messages.js";

import { participantCountItems } from "./participant-count-details.js";

test("excluded votes and people use eligibility and totals from the displayed checkpoint", () => {
  const latest = {
    participantCount: 8,
    voteCount: 11,
    requiresSurveyCompletion: true,
  };
  const [votes, people] = participantCountItems({
    kind: "mapping",
    displayed: {
      participantCount: 3,
      totalParticipantCount: 4,
      voteCount: 5,
      totalVoteCount: 8,
      requiresSurveyCompletion: false,
      opinions: [
        { votes: { agree: 1, disagree: 0, pass: 1 } },
        { votes: { agree: 2, disagree: 1, pass: 0 } },
      ],
    },
    latest,
  });
  expect(votes.value).toBe(5);
  expect(votes.detail().primary).toEqual({
    label: m.participant_counts_used_analysis(),
    value: 5,
  });
  expect(votes.detail().rows).toEqual([
    { label: m.participant_counts_latest(), value: 11 },
    { label: m.authoring_agree(), value: 3 },
    { label: m.authoring_disagree(), value: 1 },
    { label: m.authoring_unsure(), value: 1 },
  ]);
  expect(votes.detail().exclusions).toEqual({
    count: 3,
    reasons: [m.participant_counts_moderated_votes()],
  });
  expect(people.detail().exclusions?.count).toBe(1);
});

test("a partial opinion list cannot describe the distribution of all votes", () => {
  const [votes] = participantCountItems({
    kind: "mapping",
    displayed: {
      participantCount: 3,
      voteCount: 6,
      opinions: [{ votes: { agree: 2, disagree: 1, pass: 0 } }],
    },
    latest: undefined,
  });
  expect(votes.detail().primary?.value).toBe(6);
  expect(votes.detail().rows).toEqual([]);
});

test("a missing checkpoint comparison count is not replaced by the latest count", () => {
  const latest = {
    participantCount: 12,
    comparisonCount: 60,
    totalParticipantCount: 14,
  };
  const items = participantCountItems({
    kind: "comparisons",
    displayed: { participantCount: 2, comparisonCount: undefined },
    latest,
  });
  expect(items.map((item) => item.metric)).toEqual(["participants"]);
  expect(items[0].detail().primary).toEqual({
    label: m.participant_counts_used_ranking(),
    value: 2,
  });
  expect(items[0].detail().rows.map((row) => row.value)).toEqual([12]);
  expect(items[0].detail().exclusions).toBeUndefined();
});

test("a ranking can exclude comparisons without excluding any participants", () => {
  const displayed = {
    comparisonCount: 7,
    totalComparisonCount: 10,
    participantCount: 3,
    totalParticipantCount: 3,
    requiresSurveyCompletion: true,
  };
  const [comparisons, people] = participantCountItems({
    kind: "comparisons",
    displayed,
    latest: { participantCount: 3, comparisonCount: 9 },
  });
  expect(comparisons.detail().exclusions?.count).toBe(3);
  expect(comparisons.detail().exclusions?.reasons).toContain(
    m.participant_counts_required_survey(),
  );
  expect(people.detail().primary?.value).toBe(3);
  expect(people.detail().rows).toEqual([]);
  expect(people.detail().exclusions).toBeUndefined();
});
