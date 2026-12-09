import type {
  PolisAnalysis,
  PolisAnalysisSnapshot,
  PolisGroupCandidate,
  PolisOpinion,
  PolisOpinionGroup,
  PolisVotes,
} from "$logic/agora/polis-analysis.js";

import type { ProjectSurvey } from "../../../../../../shared/src/projectSurvey.js";
import type { SampleMappingParticipation } from "../projects.js";

export const sampleMappingParticipation: SampleMappingParticipation = {
  username: "silver_maple",
  authoredOpinionIds: new Set(["drinking-tap"]),
  votes: new Map([
    ["trial", "agree"],
    ["parking", "disagree"],
    ["market", "pass"],
  ]),
};

// Each solution partitions the same six cohorts, so switching the group count
// never changes the conversation-wide results. The latest frame also has 12
// participants outside any group.
type CohortCounts = readonly [number, number, number, number, number, number];
type Ballots = readonly [agree: number, disagree: number, noVote: number];
type Profile = "workshop" | "latest";
const sizes = {
  workshop: [35, 25, 32, 28, 24, 16],
  latest: [70, 50, 55, 45, 48, 32],
} as const;

interface SampleOpinion {
  id: string;
  identity: PolisOpinion["identity"];
  text: string;
  edited?: boolean;
  workshop: readonly Ballots[];
  latest: readonly Ballots[];
  ungrouped: Ballots;
}

const opinions: readonly SampleOpinion[] = [
  {
    id: "shelters",
    identity: { kind: "seed" },
    text: "Add shade and seating at the bus stops people already use. At the clinic stop my dad stands in the sun, even though there’s a bench across the road.\n\nPut the first shelter on the clinic side, with a seat high enough to get up from and space beside it for a wheelchair. Ask people waiting for the afternoon bus where the shade falls.",
    workshop: [
      [20, 6, 4],
      [18, 3, 2],
      [22, 3, 4],
      [26, 0, 2],
      [16, 3, 3],
      [8, 3, 3],
    ],
    latest: [
      [46, 8, 8],
      [38, 4, 4],
      [42, 5, 4],
      [43, 0, 0],
      [32, 6, 4],
      [16, 6, 4],
    ],
    ungrouped: [3, 0, 8],
  },
  {
    id: "trial",
    identity: { kind: "seed" },
    text: "Try one greener block for a summer and publish the costs before expanding.",
    workshop: [
      [21, 6, 5],
      [12, 6, 4],
      [17, 7, 5],
      [19, 3, 4],
      [21, 0, 1],
      [11, 2, 3],
    ],
    latest: [
      [46, 10, 6],
      [26, 14, 6],
      [32, 9, 4],
      [33, 5, 1],
      [45, 1, 1],
      [23, 3, 3],
    ],
    ungrouped: [2, 0, 10],
  },
  {
    id: "upkeep",
    identity: { kind: "seed" },
    text: "Use this year’s street budget for planting and start funding maintenance next year.",
    workshop: [
      [8, 18, 4],
      [3, 15, 2],
      [6, 19, 5],
      [6, 14, 4],
      [4, 15, 4],
      [0, 15, 0],
    ],
    latest: [
      [19, 38, 7],
      [5, 34, 5],
      [10, 35, 5],
      [10, 20, 5],
      [4, 37, 4],
      [0, 31, 0],
    ],
    ungrouped: [0, 2, 9],
  },
  {
    id: "crossings",
    identity: { kind: "seed" },
    text: "Move the crossing outside the library to the end of the block to make room for trees.",
    workshop: [
      [12, 15, 4],
      [3, 15, 2],
      [0, 29, 2],
      [3, 19, 4],
      [6, 11, 4],
      [2, 11, 2],
    ],
    latest: [
      [19, 31, 8],
      [5, 35, 4],
      [1, 52, 1],
      [4, 32, 4],
      [8, 28, 6],
      [4, 24, 2],
    ],
    ungrouped: [1, 2, 9],
  },
  {
    id: "parking",
    identity: { kind: "seed" },
    text: "Replace one in three kerbside parking spaces with trees and rain gardens.",
    edited: true,
    workshop: [
      [30, 2, 2],
      [14, 4, 4],
      [4, 24, 2],
      [8, 12, 4],
      [9, 8, 4],
      [3, 8, 2],
    ],
    latest: [
      [64, 3, 1],
      [32, 9, 5],
      [4, 47, 2],
      [10, 23, 3],
      [20, 16, 5],
      [8, 16, 3],
    ],
    ungrouped: [2, 2, 8],
  },
  {
    id: "market",
    identity: { kind: "seed" },
    text: "Keep Market Street car-free throughout the week, not just on market days.",
    workshop: [
      [18, 10, 4],
      [21, 2, 2],
      [7, 17, 4],
      [12, 7, 5],
      [3, 15, 4],
      [1, 11, 2],
    ],
    latest: [
      [39, 16, 5],
      [45, 2, 1],
      [12, 24, 6],
      [23, 10, 4],
      [6, 35, 2],
      [2, 25, 2],
    ],
    ungrouped: [1, 1, 9],
  },
  {
    id: "dropoffs",
    identity: { kind: "seed" },
    text: "Keep two kerbside spaces outside the library for passenger drop-offs.",
    workshop: [
      [10, 19, 3],
      [6, 15, 2],
      [30, 0, 1],
      [18, 3, 3],
      [10, 9, 2],
      [8, 5, 2],
    ],
    latest: [
      [23, 38, 4],
      [13, 28, 2],
      [54, 0, 1],
      [36, 3, 3],
      [22, 16, 5],
      [18, 8, 3],
    ],
    ungrouped: [3, 1, 8],
  },
  {
    id: "drinking-tap",
    identity: {
      kind: "submitted",
      createdAt: Date.UTC(2026, 4, 2, 8, 15),
      participant: {
        username: sampleMappingParticipation.username,
      },
    },
    text: "I walk my kids home through the square. A drinking tap by the playground would save us buying bottled water on hot days.",
    workshop: [
      [13, 3, 8],
      [12, 4, 7],
      [14, 2, 7],
      [11, 3, 6],
      [9, 3, 4],
      [6, 2, 4],
    ],
    latest: [
      [47, 5, 12],
      [30, 4, 13],
      [36, 5, 10],
      [31, 3, 9],
      [29, 3, 7],
      [21, 2, 6],
    ],
    ungrouped: [6, 1, 4],
  },
  {
    id: "delivery-bay",
    identity: {
      kind: "submitted",
      participant: { username: "blue_basil" },
      createdAt: Date.UTC(2026, 4, 2, 8, 5),
    },
    text: "At our bakery the flour delivery arrives before seven. Give vans a morning loading slot, then let the same space become bike parking for the rest of the day.",
    workshop: [
      [8, 8, 10],
      [6, 5, 8],
      [7, 9, 8],
      [7, 7, 6],
      [7, 5, 5],
      [5, 4, 5],
    ],
    latest: [
      [27, 21, 16],
      [18, 12, 15],
      [20, 15, 17],
      [18, 13, 10],
      [15, 12, 11],
      [11, 8, 9],
    ],
    ungrouped: [3, 2, 6],
  },
];

const green = {
  id: "green",
  name: "Green advocates",
  description:
    "Support replacing some parking with trees and making Market Street car-free.",
  cohorts: [0, 1],
  latest: ["parking", "market"],
  workshop: ["market", "parking"],
};
const solutions = {
  2: [
    green,
    {
      id: "access-trial",
      name: "Access and trial supporters",
      description:
        "Favour accessible stops and a trial before committing to wider changes.",
      cohorts: [2, 3, 4, 5],
      latest: ["dropoffs", "trial", "parking", "crossings", "shelters"],
      workshop: ["trial", "dropoffs", "parking"],
    },
  ],
  3: [
    green,
    {
      id: "access",
      name: "Access champions",
      // Exercise the 1,000-character AI description limit.
      description:
        "For this group, the library crossing, nearby drop-off spaces and the bus stops are parts of the same journey. " +
        "A greener street is welcome if people can still get from the bus or a car to the library without walking to the end of the block to cross. " +
        "Keeping two passenger drop-off spaces outside the library draws broad support here. Members also back shade and seating at the stops people already use. " +
        "They tend to oppose replacing one in three kerbside spaces with trees and rain gardens, but that does not mean they oppose planting throughout the high street. " +
        "Their votes distinguish changes that make a stop more comfortable from changes that move a crossing or remove a place to set someone down. " +
        "A summer trial on one block, with its costs published before any extension, is more popular here than a permanent change to market-day traffic. " +
        "On keeping Market Street car-free all week, agreement and disagreement are nearly even. The clearest agreement is on keeping the library within easy reach.",
      cohorts: [2, 3],
      latest: ["dropoffs", "crossings", "shelters", "parking", "trial"],
      workshop: ["shelters", "dropoffs", "crossings"],
    },
    {
      id: "practical",
      name: "Practical planners",
      description:
        "Prefer a summer trial before committing, with money set aside for maintenance.",
      cohorts: [4, 5],
      latest: ["trial", "upkeep", "market"],
      workshop: ["upkeep", "trial", "market"],
    },
  ],
  6: [
    {
      id: "trees",
      name: "Street tree advocates",
      description: "Would give up some kerbside parking to plant more trees.",
      cohorts: [0],
      latest: ["parking", "trial"],
      workshop: ["parking", "trial"],
    },
    {
      id: "walking",
      name: "Car-free market supporters",
      description: "Want Market Street to stay car-free throughout the week.",
      cohorts: [1],
      latest: ["market", "crossings"],
      workshop: ["market", "shelters"],
    },
    {
      id: "library",
      name: "Library access advocates",
      description:
        "Want to keep the library crossing and nearby passenger drop-offs.",
      cohorts: [2],
      latest: ["dropoffs", "crossings", "parking"],
      workshop: ["crossings", "dropoffs", "parking"],
    },
    {
      id: "transit",
      name: "Bus stop regulars",
      description:
        "Prioritise shade and seating at the bus stops they already use.",
      cohorts: [3],
      latest: ["shelters", "dropoffs"],
      workshop: ["shelters", "crossings"],
    },
    {
      id: "trial",
      name: "Summer trial supporters",
      description: "Prefer trying changes on one block before expanding them.",
      cohorts: [4],
      latest: ["trial", "market"],
      workshop: ["trial", "market"],
    },
    {
      id: "budget",
      name: "Maintenance budget planners",
      description:
        "Want to fund maintenance from the start rather than defer it.",
      cohorts: [5],
      latest: ["upkeep", "market"],
      workshop: ["upkeep", "market"],
    },
  ],
};

const questions = [
  {
    id: "39a2ca95-4f3e-4d19-8f61-cddfb944ee93",
    title: "How do you usually reach the high street?",
    choices: ["On foot or by bike", "By public transport", "By car"],
    weights: [
      [64, 26],
      [34, 44],
      [30, 25],
    ],
  },
  {
    id: "8a014982-fd90-4f67-9ed1-8044d271f0ea",
    title: "How often do you visit the shops on Market Street?",
    choices: ["Most days", "Once or twice a week", "Less frequently"],
    weights: [
      [40, 45],
      [42, 34],
      [26, 52],
    ],
  },
  {
    id: "3ebeb816-c5cd-45c8-8eb9-d394156a90c9",
    title: "Which improvement would you try first?",
    choices: [
      "More shade",
      "Accessible crossing points",
      "A time-limited trial",
    ],
    weights: [
      [74, 19],
      [22, 66],
      [17, 15],
    ],
  },
  {
    id: "9040937f-d28d-442d-a280-db2593f540e0",
    title: "When do you find the street hardest to use?",
    choices: ["Weekday mornings", "During the market", "Evenings"],
    weights: [
      [28, 50],
      [38, 47],
      [24, 55],
    ],
  },
] as const;

export function sampleMappingSurvey(): ProjectSurvey {
  return {
    questions: questions.map(({ id, title, choices }) => ({
      id,
      prompt: title,
      options: choices.map((label) => ({ id: crypto.randomUUID(), label })),
      multiple: false,
      minSelections: 1,
      required: false,
      isPublicAggregateSuppressionEnabled: true,
    })),
  };
}

const outcomes: PolisGroupCandidate["outcomes"] = {
  approved: {
    qualifiedOpinionIds: ["shelters", "trial", "drinking-tap"],
    lowerRankedOpinionIds: [
      "dropoffs",
      "parking",
      "market",
      "upkeep",
      "crossings",
      "delivery-bay",
    ],
  },
  rejected: {
    qualifiedOpinionIds: ["upkeep", "crossings"],
    lowerRankedOpinionIds: [
      "market",
      "parking",
      "dropoffs",
      "trial",
      "shelters",
      "delivery-bay",
      "drinking-tap",
    ],
  },
  divisive: {
    qualifiedOpinionIds: ["parking", "market", "dropoffs", "delivery-bay"],
    lowerRankedOpinionIds: [
      "trial",
      "upkeep",
      "crossings",
      "shelters",
      "drinking-tap",
    ],
  },
};

type Candidate = Pick<
  PolisGroupCandidate,
  "overall" | "clarity" | "balance" | "reason"
> & {
  count: keyof typeof solutions;
};
const assessments: Record<Profile, readonly Candidate[]> = {
  workshop: [
    {
      count: 2,
      overall: 81,
      clarity: 84,
      balance: 78,
      reason: "The clearest divide was between parking and trees.",
    },
    {
      count: 3,
      overall: 74,
      clarity: 62,
      balance: 86,
      reason: "Access and trial supporters voted similarly.",
    },
    {
      count: 6,
      overall: 64,
      clarity: 49,
      balance: 79,
      reason: "More detail, but the smallest group has fewer participants.",
    },
  ],
  latest: [
    {
      count: 3,
      overall: 88,
      clarity: 86,
      balance: 90,
      reason: "Distinguishes library access from summer trial priorities.",
    },
    {
      count: 2,
      overall: 76,
      clarity: 72,
      balance: 80,
      reason: "Shows the parking divide; combines access and trial supporters.",
    },
    {
      count: 6,
      overall: 72,
      clarity: 62,
      balance: 82,
      reason: "Highlights narrower priorities, with more overlap.",
    },
  ],
};

function snapshot({
  profile,
  cohortSizes,
  sixGroups = true,
}: {
  profile: Profile;
  cohortSizes: CohortCounts;
  sixGroups?: boolean;
}): PolisAnalysisSnapshot {
  const cohorts = cohortSizes.map((_, index) => index);
  const ungrouped = profile === "latest" ? 12 : 0;
  function votes({
    opinion,
    selected,
    includeUngrouped = false,
  }: {
    opinion: SampleOpinion;
    selected: readonly number[];
    includeUngrouped?: boolean;
  }): PolisVotes {
    let agree = 0,
      disagree = 0,
      pass = 0;
    if (includeUngrouped && ungrouped) {
      const [a, d, unvoted] = opinion.ungrouped;
      agree = a;
      disagree = d;
      pass = ungrouped - a - d - unvoted;
    }
    for (const index of selected) {
      const [a, d, unvoted] = opinion[profile][index];
      const size = sizes[profile][index];
      // Round cumulative boundaries so agree/disagree/pass/no-vote still partition the cohort.
      const portion = (n: number) =>
        Math.round((n * cohortSizes[index]) / size);
      agree += portion(a);
      disagree += portion(a + d) - portion(a);
      pass += portion(size - unvoted) - portion(a + d);
    }
    return { agree, disagree, pass };
  }
  function surveyCounts({
    question,
    selected,
  }: {
    question: (typeof questions)[number];
    selected: readonly number[];
  }) {
    const counts = [0, 0, 0];
    for (const index of selected) {
      const [first, second] = question.weights[Math.floor(index / 2)];
      const before = index % 2 === 1 ? cohortSizes[index - 1] : 0;
      const size = cohortSizes[index];
      const portion = (percent: number) =>
        Math.round(((before + size) * percent) / 100) -
        Math.round((before * percent) / 100);
      const a = portion(first);
      const b = portion(second);
      counts[0] += a;
      counts[1] += b;
      counts[2] += size - a - b;
    }
    return counts;
  }
  const results = opinions.map((opinion): PolisOpinion => ({
    id: opinion.id,
    text: opinion.text,
    edited: opinion.edited,
    identity: opinion.identity,
    votes: votes({ opinion, selected: cohorts, includeUngrouped: true }),
  }));
  const participantCount = cohortSizes.reduce<number>(
    (sum, n) => sum + n,
    ungrouped,
  );
  const voteCount = results.reduce(
    (n, { votes }) => n + votes.agree + votes.disagree + votes.pass,
    0,
  );
  return {
    participantCount,
    voteCount,
    // Two people voted on the moderated bus statement before the first
    // checkpoint. One also voted on a statement that remained in the analysis.
    totalParticipantCount: participantCount + 1,
    totalVoteCount: voteCount + 2,
    requiresSurveyCompletion: false,
    opinions: results,
    candidates: assessments[profile]
      .filter((c) => sixGroups || c.count !== 6)
      .map((candidate) => {
        const solution = solutions[candidate.count];
        return {
          ...candidate,
          outcomes,
          myGroupId: solution.find((group) => group.cohorts.includes(2))?.id,
          groups: solution.map((group): PolisOpinionGroup => ({
            id: group.id,
            name: group.name,
            description: group.description,
            participantCount: group.cohorts.reduce(
              (sum, index) => sum + cohortSizes[index],
              0,
            ),
            representativeOpinionIds: group[profile],
            votes: Object.fromEntries(
              opinions.map((opinion) => [
                opinion.id,
                votes({ opinion, selected: group.cohorts }),
              ]),
            ),
            surveyCounts: Object.fromEntries(
              questions.map((question) => [
                question.id,
                surveyCounts({ question, selected: group.cohorts }),
              ]),
            ),
          })),
        };
      }),
    survey: questions.map((question) => ({
      id: question.id,
      title: question.title,
      choices: question.choices,
      counts: surveyCounts({ question, selected: cohorts }),
    })),
  };
}

// The mock QV close pins the three-group Workshop frame. Both its group
// sizes and the ballot assignments reference this same fixture partition.
const workshopCheckpoint = {
  id: "workshop",
  day: "2026-05-08",
  name: "Workshop",
};
export const closingQvMappingSolution = {
  checkpointName: workshopCheckpoint.name,
  groups: solutions[3].map(({ id, name, cohorts }) => ({
    id,
    name,
    participantCount: cohorts.reduce((sum, i) => sum + sizes.workshop[i], 0),
  })),
  participantCount: sizes.workshop.reduce<number>((sum, n) => sum + n, 0),
};

export function sampleMappingPartition(groups: readonly { id: string }[]) {
  const solution = Object.values(solutions).find(
    (s) =>
      s.length === groups.length && s.every((g, i) => g.id === groups[i].id),
  );
  return solution?.map((g) => g.cohorts);
}

export function samplePolisAnalysis(): PolisAnalysis {
  const current = snapshot({ profile: "latest", cohortSizes: sizes.latest });
  const history = [
    {
      id: "first",
      day: "2026-05-02",
      name: "Opening",
      reason: "First analysis",
      cohortSizes: [6, 4, 6, 5, 4, 3],
      sixGroups: false,
    },
    {
      id: "spring",
      day: "2026-05-02",
      name: "Afternoon",
      reason: "250 votes",
      cohortSizes: [9, 7, 9, 7, 6, 4],
      sixGroups: false,
    },
    {
      id: "morning",
      day: "2026-05-03",
      name: "Morning",
      reason: "50 participants",
      cohortSizes: [12, 8, 10, 9, 8, 5],
      sixGroups: false,
    },
    {
      id: "afternoon",
      day: "2026-05-03",
      name: "Afternoon",
      reason: "6 groups available",
      cohortSizes: [15, 11, 14, 12, 10, 7],
    },
    {
      id: "midweek",
      day: "2026-05-05",
      name: "Midweek",
      reason: "500 votes",
      cohortSizes: [18, 13, 17, 15, 13, 8],
    },
    {
      ...workshopCheckpoint,
      reason: "100 participants",
      cohortSizes: sizes.workshop,
    },
    {
      id: "followup",
      day: "2026-05-14",
      name: "Morning",
      reason: "1,000 votes",
      cohortSizes: [40, 28, 36, 32, 27, 18],
    },
    {
      id: "evening",
      day: "2026-05-14",
      name: "Evening",
      reason: "250 participants",
      cohortSizes: [56, 40, 51, 44, 38, 26],
    },
  ] satisfies {
    id: string;
    day: string;
    name: string;
    reason: string;
    cohortSizes: CohortCounts;
    sixGroups?: boolean;
  }[];
  return {
    current,
    checkpoints: [
      ...history.map(({ cohortSizes, sixGroups, ...checkpoint }) => ({
        ...checkpoint,
        snapshot: snapshot({ profile: "workshop", cohortSizes, sixGroups }),
      })),
      {
        id: "latest",
        day: "2026-05-22",
        name: "Latest",
        reason: "Auto: 2 → 3 groups",
        snapshot: current,
      },
    ],
  };
}
