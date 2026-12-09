import type {
  InboxNotification,
  NotificationPage,
  PreviewInboxDetails,
} from "../../notifications.js";

const olderStatements = [
  { slug: "shade", text: "Plant shade trees along the walk to the station." },
  { slug: "kerbs", text: "Lower the kerbs at the market crossing." },
  { slug: "bus-stop", text: "Add a shelter at the northbound bus stop." },
  { slug: "bikes", text: "Put bike racks outside the library." },
  { slug: "school", text: "Keep the school entrance clear at pickup time." },
  { slug: "signs", text: "Mark the accessible route through the park." },
  { slug: "benches", text: "Add more places to sit along the river." },
  { slug: "junction", text: "Make the turn onto Bridge Street easier to see." },
];

export function sampleNotificationPage({
  openedAt,
  acknowledgedInvitations,
  lastSlugId,
  details,
}: {
  openedAt: number;
  acknowledgedInvitations: ReadonlySet<string> | undefined;
  lastSlugId?: string;
  details: PreviewInboxDetails | undefined;
}): NotificationPage {
  const minutesAgo = (minutes: number) =>
    new Date(openedAt - minutes * 60_000).toISOString();
  const conversationSlugId = "riverside";
  const notificationList = [
    ...(details?.invitations ?? []).map(
      ({ id, createdAt, organizationName }) =>
        ({
          slugId: id,
          createdAt: new Date(createdAt).toISOString(),
          organizationName,
          type: "organization_invitation",
          isRead: acknowledgedInvitations?.has(id) ?? false,
        }) satisfies InboxNotification,
    ),
    {
      slugId: "votes",
      type: "opinion_vote",
      numVotes: 5,
      isSeed: false,
      isRead: acknowledgedInvitations !== undefined,
      createdAt: minutesAgo(3),
      message: "Give people more time to cross the road near Riverside School.",
      routeTarget: {
        type: "opinion",
        conversationSlugId,
        opinionSlugId: "crossing",
      },
    },
    {
      slugId: "statement",
      type: "new_opinion",
      username: "river_walker",
      isRead: acknowledgedInvitations !== undefined,
      createdAt: minutesAgo(24),
      message: "A bench at the bus stop would make the trip easier.",
      routeTarget: {
        type: "opinion",
        conversationSlugId,
        opinionSlugId: "bench",
      },
    },
    {
      slugId: "export",
      type: "export_completed",
      isRead: true,
      createdAt: minutesAgo(90),
      conversationTitle: "Safer streets for Riverside",
      routeTarget: {
        type: "export",
        conversationSlugId,
        exportSlugId: "report",
      },
    },
    {
      slugId: "seed",
      type: "opinion_vote",
      numVotes: 1,
      isSeed: true,
      isRead: true,
      createdAt: minutesAgo(1500),
      message: "Improve lighting on the riverside path.",
      routeTarget: {
        type: "opinion",
        conversationSlugId,
        opinionSlugId: "lighting",
      },
    },
    ...olderStatements.map(
      ({ slug: opinionSlugId, text }, index) =>
        ({
          slugId: `v-${opinionSlugId}`,
          type: "opinion_vote",
          isSeed: false,
          numVotes: 1,
          isRead: true,
          createdAt: minutesAgo((index + 2) * 24 * 60),
          message: text,
          routeTarget: { type: "opinion", conversationSlugId, opinionSlugId },
        }) satisfies InboxNotification,
    ),
  ] satisfies NotificationPage["notificationList"];
  notificationList.sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const cursor = notificationList.findIndex((row) => row.slugId === lastSlugId);
  const start =
    lastSlugId !== undefined && cursor < 0
      ? notificationList.length
      : cursor + 1;
  const end = start + 8;
  return {
    notificationList: notificationList.slice(start, end),
    hasMore: end < notificationList.length,
    stickyNotificationList:
      details?.hasEmail || lastSlugId !== undefined
        ? []
        : [
            {
              type: "security_add_email",
              slugId: "add-email",
              createdAt: minutesAgo(1800),
              isRead: false,
              isSticky: true,
              routeTarget: { type: "settings" },
            },
          ],
  };
}
