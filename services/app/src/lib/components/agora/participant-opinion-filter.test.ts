import { expect, test } from "vitest";

import { recentlyVotedOpinions } from "./participant-opinion-filter.js";

test("My votes shows current wording voted on locally before unchanged sample votes", () => {
  const votes = { agree: 1, disagree: 1, pass: 0 };
  const opinions = [
    { id: "unchanged", votes },
    { id: "revoted", votes },
    { id: "rewritten", votes: undefined },
    { id: "new", votes: undefined },
  ];
  const result = recentlyVotedOpinions({
    opinionsById: new Map(opinions.map((item) => [item.id, item])),
    sampleVotes: new Map([
      ["unchanged", "agree"],
      ["revoted", "agree"],
      ["rewritten", "agree"],
    ]),
    localVotes: new Map([
      ["new", "agree"],
      ["revoted", "disagree"],
    ]),
  });

  expect(result.map(({ id }) => id)).toEqual(["revoted", "new", "unchanged"]);
});
