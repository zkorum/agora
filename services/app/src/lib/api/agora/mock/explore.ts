import type { CreatedProjectConversation } from "../conversation-setup.js";
import type { ExploreOrganization, ExploreProject } from "../explore.js";
import type {
  ParticipantProject,
  ParticipantShareSource,
} from "../participant-project.js";
import { civic, harbour, riverside, trail } from "./organization-fixtures.js";
import {
  createPublicParticipantSample,
  publicSampleHistoryDestination,
  publicSampleSlug,
} from "./public-participant-sample.js";

const market = {
  organizationSlug: "town-market",
  name: "Town Market Council",
  initials: "TM",
};
const wetlands = {
  organizationSlug: "wetland-watch",
  name: "Wetland Watch",
  initials: "WW",
};
const orchard = {
  organizationSlug: "orchard-circle",
  name: "Orchard Circle",
  initials: "OC",
};
const rail = {
  organizationSlug: "station-neighbours",
  name: "Station Neighbours",
  initials: "SN",
};
const voices = {
  organizationSlug: "valley-voices",
  name: "Valley Voices",
  initials: "VV",
};
const organizations: readonly ExploreOrganization[] = [
  riverside,
  civic,
  harbour,
  trail,
  market,
  wetlands,
  orchard,
  rail,
  voices,
];

type Credit = ParticipantProject["credits"][number];
function credit({
  org,
  role,
}: {
  org: ExploreOrganization;
  role: NonNullable<Credit["role"]>;
}): Credit {
  return {
    organizationSlug: org.organizationSlug,
    name: org.name,
    initials: org.initials,
    image: org.image,
    tone: org.tone,
    role,
  };
}
interface DirectoryExample {
  projectSlug: string;
  projectTitle: string;
  body: string;
  date: string;
  weeklyParticipantCount: number;
  credits: Credit[];
  activities: readonly {
    id: string;
    title: string;
    status: "open" | "closed";
    history?: "visited" | "participated";
  }[];
}
// Snapshot of distinct contributing participants for the sample week ending 5 December.
// Counts are deliberately independent of the number of views or published activities.
const fixtures: DirectoryExample[] = [
  {
    projectSlug: "safer-streets",
    projectTitle: "Safer streets for Riverside",
    body: "Help choose the crossings and walking routes that need attention first.",
    date: "2026-09-10",
    weeklyParticipantCount: 84,
    credits: [
      credit({ org: riverside, role: "project_owner" }),
      credit({ org: civic, role: "partner" }),
    ],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000001",
        title: "Pinpoint difficult crossings",
        status: "open",
        history: "participated",
      },
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000002",
        title: "Review the street audit",
        status: "closed",
      },
    ],
  },
  {
    projectSlug: "neighbourhood-energy",
    projectTitle:
      "Energy for our neighbourhood: how can renters, shopkeepers and homeowners share the power from the solar panels on Harbour Market?",
    body: "The panels on Harbour Market generate the most electricity at midday, when many neighbours are away from home. Should that power run the market fridges, charge a shared battery for the evening or help lower bills for nearby flats? Compare ways to share locally generated energy and tell us what would make a difference on your street.",
    date: "2026-10-12",
    weeklyParticipantCount: 57,
    credits: [
      credit({ org: harbour, role: "project_owner" }),
      credit({ org: riverside, role: "partner" }),
    ],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000003",
        title: "Choose our energy priorities",
        status: "open",
        history: "visited",
      },
    ],
  },
  {
    projectSlug: "library-chapter",
    projectTitle: "A new chapter for the library",
    body: "Shape what the library offers after school and at weekends.",
    date: "2026-12-04",
    weeklyParticipantCount: 4,
    credits: [credit({ org: riverside, role: "project_owner" })],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000004",
        title: "Suggest after-school activities",
        status: "open",
      },
    ],
  },
  {
    projectSlug: "room-to-grow",
    projectTitle: "Room to grow",
    body: "Find a home for the next community garden.",
    date: "2026-12-02",
    weeklyParticipantCount: 0,
    credits: [credit({ org: civic, role: "project_owner" })],
    activities: [],
  },
  {
    projectSlug: "warmer-homes",
    projectTitle: "Warmer homes this winter",
    body: "Review the community’s priorities for home insulation.",
    date: "2026-10-26",
    weeklyParticipantCount: 0,
    credits: [
      credit({ org: harbour, role: "project_owner" }),
      credit({ org: civic, role: "sponsor" }),
    ],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000005",
        title: "Suggest insulation options",
        status: "closed",
      },
    ],
  },
  {
    projectSlug: "youth-assembly",
    projectTitle: "Youth assembly priorities",
    body: "Decide which resident proposals the youth assembly should take forward.",
    date: "2026-11-18",
    weeklyParticipantCount: 29,
    credits: [
      credit({ org: civic, role: "project_owner" }),
      { name: "Neighbourhood Greening Fund", role: "sponsor" },
    ],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000006",
        title: "Choose priorities for the assembly",
        status: "open",
      },
    ],
  },
  {
    projectSlug: "valley-paths",
    projectTitle: "Walking the valley paths",
    body: "Map the gaps between walking routes.",
    date: "2026-09-02",
    weeklyParticipantCount: 3,
    credits: [credit({ org: trail, role: "project_owner" })],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000007",
        title: "Identify a missing connection",
        status: "open",
      },
    ],
  },
  {
    projectSlug: "market-hours",
    projectTitle: "Market opening hours",
    body: "Choose market hours that work for shoppers and stallholders.",
    date: "2026-09-01",
    weeklyParticipantCount: 2,
    credits: [credit({ org: market, role: "project_owner" })],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000008",
        title: "Compare market schedules",
        status: "open",
      },
    ],
  },
  {
    projectSlug: "wetland-survey",
    projectTitle: "A future for the wetlands",
    body: "Gather observations from the wetland boardwalk.",
    date: "2026-08-30",
    weeklyParticipantCount: 1,
    credits: [credit({ org: wetlands, role: "project_owner" })],
    activities: [
      {
        id: "bdc68941-c2a7-45bd-a4f8-000000000009",
        title: "Share your wetland observations",
        status: "open",
      },
    ],
  },
  {
    projectSlug: "orchard-plan",
    projectTitle: "Planning the community orchard",
    body: "Discuss planting and care of shared fruit trees.",
    date: "2026-08-21",
    weeklyParticipantCount: 0,
    credits: [credit({ org: orchard, role: "project_owner" })],
    activities: [],
  },
  {
    projectSlug: "station-square",
    projectTitle: "Station Square after dark",
    body: "Identify places where lighting would help.",
    date: "2026-08-20",
    weeklyParticipantCount: 0,
    credits: [credit({ org: rail, role: "project_owner" })],
    activities: [],
  },
  {
    projectSlug: "park-benches",
    projectTitle: "Rest stops along the trail",
    body: "Help place new benches along the walking route.",
    date: "2026-08-19",
    weeklyParticipantCount: 0,
    credits: [credit({ org: trail, role: "project_owner" })],
    activities: [],
  },
  {
    projectSlug: "food-stalls",
    projectTitle: "Space for local food stalls",
    body: "Consider layouts for the town square.",
    date: "2026-08-18",
    weeklyParticipantCount: 0,
    credits: [credit({ org: market, role: "project_owner" })],
    activities: [],
  },
];

function createExploreExamples() {
  return fixtures.map(
    ({
      projectSlug,
      projectTitle,
      body,
      date,
      weeklyParticipantCount,
      credits,
      activities,
    }) => {
      const createdAt = `${date}T12:00:00.000Z`;
      const project: ParticipantProject = {
        projectSlug,
        projectTitle,
        body,
        credits,
        directoryVisibility: "listed",
        contentLocalizations: [],
        authentication: "guest",
      };
      const conversations = activities.map(
        ({ id, title, status }): CreatedProjectConversation => ({
          projectSlug,
          id,
          status,
          createdAt,
          revision: 0,
          seedIds: [],
          setup: {
            conversationType: "gathering",
            title,
            description: body,
            allowNewResponses: true,
            responseVisibility: "everyone",
            responseFormat: [
              {
                fieldId: "af1a7536-7cdd-4663-abb3-95bea5227af7",
                label: "Your suggestion",
                required: true,
                characterLimit: 1000,
              },
            ],
            seedGatheringResponses: [],
          },
        }),
      );
      return {
        listing: {
          project,
          createdAt,
          weeklyParticipantCount,
          activityCount: conversations.length,
        } satisfies ExploreProject,
        preview: {
          version: 4 as const,
          project,
          createdAt,
          weeklyParticipantCount,
          conversations,
          sampleAnalysisIds: new Set<string>(),
          importedHash: undefined,
          analysis: undefined,
        },
      };
    },
  );
}

/** Portable participant links resolve from the same fixtures used for directory listings.
 * The older Riverside demo also recognizes an unmodified copy of its starter project. */
export function createPublicParticipantCatalog() {
  const examples = createExploreExamples();
  const bySlug = new Map(
    examples.map(({ preview }) => [preview.project.projectSlug, preview]),
  );
  let starter: ReturnType<typeof createPublicParticipantSample> | undefined;
  const publicStarter = () => (starter ??= createPublicParticipantSample());
  const now = Date.now();
  const historyExamples = [
    { ...publicSampleHistoryDestination, participated: false },
    ...fixtures.flatMap(({ projectSlug, activities }) =>
      activities.flatMap(({ id, history }) =>
        history
          ? [
              {
                projectSlug,
                conversationId: id,
                participated: history === "participated",
              },
            ]
          : [],
      ),
    ),
  ].map((entry, index) => ({
    ...entry,
    visitedAt: now - (index + 1) * 86_400_000,
  }));
  return {
    historyExamples,
    directory: {
      organizations,
      projects: examples.map(({ listing }) => listing),
    },
    previewFor: (slug: string) =>
      slug === publicSampleSlug ? publicStarter().preview : bySlug.get(slug),
    destination: (source: ParticipantShareSource) => {
      const { project, conversationId } = source;
      const example = bySlug.get(project.projectSlug);
      if (example?.project !== project)
        return publicStarter().destination(source);
      if (!conversationId) return { projectSlug: project.projectSlug };
      return example.conversations.some(({ id }) => id === conversationId)
        ? { projectSlug: project.projectSlug, conversationId }
        : undefined;
    },
  };
}
