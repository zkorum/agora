import type { PostApiV1NotificationInboxResponse } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import {
  participantConversationHref,
  participantOpinionHref,
} from "$logic/agora/participant-paths.js";
import { formatAmount } from "$logic/shared/format-amount.js";
import type {
  Notifications,
  NotificationSource,
} from "$state/agora/notifications.svelte.js";
import type { NotificationItemProps } from "$ui/agora/view-types.js";
import type { IconName } from "$ui/shared/view-types.js";

import { exportFailureMessages } from "./conversation-export-presentation.js";
import {
  managementConversationHref,
  managementProjectSlugHref,
  moderationQueueHref,
} from "./management-navigation.js";
import { roleLabel } from "./organization-links.js";

type InboxNotification =
  PostApiV1NotificationInboxResponse["notificationList"][number];
type InboxEvent = Extract<InboxNotification, { type: "inbox_event" }>;
export const eventPresentation = {
  created: { title: m.notification_created, leading: "folder" },
  listed: { title: m.project_workspace_published, leading: "explore" },
  unlisted: { title: m.project_workspace_unpublished, leading: "explore" },
  published: { title: m.notification_published, leading: "megaphone" },
  closed: { title: m.participant_activity_closed, leading: "archive" },
  reopened: { title: m.participant_activity_reopened, leading: "restore" },
  owner_added: { title: m.project_ownership_added, leading: "building" },
  owner_removed: { title: m.project_ownership_removed, leading: "building" },
  role_changed: { title: m.notification_role_changed, leading: "user" },
  membership_removed: { title: m.org_member_removed, leading: "people" },
  invitation_accepted: {
    title: m.notification_invitation_accepted,
    leading: "circle-check",
  },
  invitation_declined: {
    title: m.notification_invitation_declined,
    leading: "circle-x",
  },
  access_gained: { title: m.notification_access_gained, leading: "lock-open" },
  access_lost: { title: m.notification_access_lost, leading: "link-off" },
  participation_changed: {
    title: m.notification_participation_changed,
    leading: "people",
  },
  approval_changed: {
    title: m.notification_approval_changed,
    leading: "shield",
  },
  contributions_changed: {
    title: m.notification_contributions_changed,
    leading: "settings",
  },
  visibility_changed: {
    title: m.notification_visibility_changed,
    leading: "eye",
  },
} satisfies Record<
  InboxEvent["kind"],
  { title: () => string; leading: IconName }
>;

export const decisionTitles = {
  approved: m.notification_contribution_approved,
  rejected: m.notification_contribution_rejected,
  moved: m.notification_contribution_moved,
  restored: m.notification_contribution_restored,
};
const participantModerationTitles = {
  contributions: m.participant_moderation_notice_posts,
  all: m.participant_moderation_notice_all,
  lifted: m.participant_moderation_notice_lift,
};
const remainingRestrictionTitles = {
  contributions: m.notification_lift_contributions,
  all: m.notification_lift_all,
  activities: m.notification_lift_activities,
};
type FailureReason = NonNullable<
  Extract<
    InboxNotification,
    { type: "import_failed" | "export_failed" }
  >["failureReason"]
>;
const failureMessages = {
  ...exportFailureMessages,
  invalid_data_format: m.notification_invalid_data_format,
} satisfies Record<FailureReason, () => string>;

export function resolveExportNotification({
  inbox,
  token,
}: {
  inbox: Notifications | undefined;
  token: string | undefined;
}) {
  if (!inbox || !token) return;
  return inbox.resolveExport(token);
}

type Summary = Extract<InboxNotification, { type: "activity_summary" }>;

function summaryTitle(item: Summary) {
  const count = item.count;
  if (item.kind === "review") return m.notification_pending({ count });
  if (item.kind === "milestone") return m.notification_participants({ count });
  const gathering = item.conversationType === "gathering";
  if (item.count === 1 && !item.updatedCount && item.username) {
    const single = gathering
      ? m.notification_new_response
      : m.notification_new_opinion;
    return single({ username: item.username });
  }
  const added = gathering
    ? m.notification_new_responses
    : m.notification_new_statements;
  const updated = gathering
    ? m.notification_updated_responses
    : m.notification_updated_statements;
  return [
    item.count ? added({ count }) : undefined,
    item.updatedCount ? updated({ count: item.updatedCount }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

function summaryHref({
  item,
  source,
}: {
  item: Summary;
  source?: NotificationSource;
}) {
  const { conversationSlugId, contributionSlugId } = item;
  const publicSlug = source?.publicSlug;
  const single =
    item.kind === "contributions" && item.count + item.updatedCount === 1
      ? contributionSlugId
      : undefined;
  if (item.conversationType === "polis" && single)
    return participantOpinionHref({
      conversationSlugId,
      publicSlug,
      opinionSlugId: single,
    });
  if (source?.canManage) {
    if (item.kind === "milestone" || source.prioritizationType === "qv")
      return managementConversationHref(conversationSlugId, "analysis");
    return moderationQueueHref({
      conversationSlugId,
      filter: item.kind === "review" ? "pending" : "visible",
      contributionSlugId: single,
    });
  }
  const href = participantConversationHref({ conversationSlugId, publicSlug });
  return item.kind === "milestone" ? `${href}?tab=analysis` : href;
}

interface NotificationGroup<Item> {
  id: string;
  title: string;
  items: Item[];
}

function groupByProject<Item extends InboxNotification>({
  inbox,
  items,
}: {
  inbox: Notifications;
  items: readonly Item[];
}) {
  const groups = new Map<string, NotificationGroup<Item>>();
  for (const item of items) {
    const source = inbox.sources.get(item.slugId);
    const id = source?.projectSlugId ?? `other:${item.slugId}`;
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        title: source?.projectTitle ?? m.notification_other(),
        items: [],
      };
      groups.set(id, group);
    }
    group.items.push(item);
  }
  return Array.from(groups.values());
}

export function notificationSections(inbox: Notifications) {
  const reviews: Summary[] = [];
  const personal: InboxNotification[] = [];
  const updates: InboxNotification[] = [];
  for (const item of inbox.items) {
    if (item.type === "activity_summary" && item.kind === "review")
      reviews.push(item);
    else if (
      item.type === "activity_summary" ||
      (item.type === "inbox_event" && item.category === "projects")
    )
      updates.push(item);
    else personal.push(item);
  }
  return {
    reviews: groupByProject({ inbox, items: reviews }),
    personal,
    updates,
    projects: groupByProject({ inbox, items: updates }),
  };
}

export function personalDays({
  items,
  now,
}: {
  items: readonly InboxNotification[];
  now: number;
}) {
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  const days = new Map<string, NotificationGroup<InboxNotification>>();
  for (const item of items) {
    const date = new Date(item.createdAt);
    const id = date.toDateString();
    let day = days.get(id);
    if (!day) {
      const title =
        id === today.toDateString()
          ? m.notification_today()
          : id === yesterday.toDateString()
            ? m.notification_yesterday()
            : date.toLocaleDateString(getLocale(), {
                month: "long",
                day: "numeric",
                year:
                  date.getFullYear() === today.getFullYear()
                    ? undefined
                    : "numeric",
              });
      day = { id, title, items: [] };
      days.set(id, day);
    }
    day.items.push(item);
  }
  return Array.from(days.values());
}

function conversation({
  item,
  source,
}: {
  item: InboxNotification;
  source?: NotificationSource;
}): NotificationItemProps["conversation"] {
  if (
    item.type === "follow_up_published" ||
    item.type === "contribution_decision"
  )
    return item.target ? { title: item.target.conversationTitle } : undefined;
  if (item.type === "participant_moderation") return;
  const title =
    source?.conversationTitle ??
    ("conversationTitle" in item ? item.conversationTitle : undefined);
  if (!title) return;
  if (item.type === "activity_summary")
    return {
      title,
      kind: item.conversationType,
      method: source?.prioritizationType === "qv" ? "qv" : undefined,
    };
  if (item.type === "new_opinion" || item.type === "opinion_vote")
    return { title, kind: "polis" };
  return { title };
}

export function presentNotification({
  item,
  source,
}: {
  item: InboxNotification;
  source?: NotificationSource;
}) {
  const activity = conversation({ item, source });
  const content = presentContent({ item, source });
  return {
    ...content,
    conversation: activity,
    linkLabel:
      content.linkLabel ??
      (activity && content.href
        ? `${content.title} · ${activity.title}`
        : undefined),
  };
}

function presentContent({
  item,
  source,
}: {
  item: InboxNotification;
  source?: NotificationSource;
}): Pick<
  NotificationItemProps,
  | "title"
  | "linkLabel"
  | "leading"
  | "detail"
  | "href"
  | "organizationName"
  | "roleChange"
> {
  switch (item.type) {
    case "inbox_event": {
      const { title, leading } = eventPresentation[item.kind];
      return {
        title: title(),
        leading,
        organizationName: item.organizationName,
        roleChange:
          item.kind === "role_changed" && item.previousRole && item.role
            ? {
                previous: roleLabel[item.previousRole](),
                current: roleLabel[item.role](),
              }
            : undefined,
        href:
          source?.canManage && item.kind !== "access_lost"
            ? source.conversationSlugId
              ? managementConversationHref(source.conversationSlugId)
              : managementProjectSlugHref(source.projectSlugId)
            : undefined,
      };
    }
    case "activity_summary":
      return {
        title: summaryTitle(item),
        leading:
          item.kind === "review"
            ? "clipboard-list"
            : item.kind === "milestone"
              ? "people"
              : item.username && item.count === 1 && !item.updatedCount
                ? { username: item.username }
                : "message",
        href: summaryHref({ item, source }),
      };
    case "follow_up_published": {
      const title = m.notification_follow_up_published();
      return {
        leading: item.target ? "megaphone" : "link-off",
        title,
        linkLabel: item.target
          ? `${title} ${item.target.conversationTitle}`
          : undefined,
        detail: item.target
          ? undefined
          : m.participant_conversation_not_found(),
        href: item.target
          ? participantConversationHref(item.target)
          : undefined,
      };
    }
    case "participant_moderation":
      return {
        leading:
          item.restriction === "lifted"
            ? "lock-open"
            : item.restriction === "all"
              ? "shield-ban"
              : "message-square-off",
        title: item.remainingRestriction
          ? remainingRestrictionTitles[item.remainingRestriction]()
          : participantModerationTitles[item.restriction](),
        detail:
          item.scope === "project"
            ? m.participant_moderation_notice_project({ title: item.title })
            : m.participant_moderation_notice_activity({ title: item.title }),
      };
    case "contribution_decision": {
      if (!item.target)
        return {
          leading: "link-off",
          title: m.notification_contribution_unavailable(),
        };
      const { decision } = item.target;
      return {
        leading: (
          {
            approved: "circle-check",
            rejected: "circle-x",
            moved: "archive",
            restored: "restore",
          } as const
        )[decision],
        title: decisionTitles[decision](),
        href: `${participantConversationHref(item.target)}#decision-${encodeURIComponent(item.slugId)}`,
      };
    }
    case "new_opinion":
      return {
        leading: { username: item.username },
        title: m.notification_new_opinion({ username: item.username }),
        href: participantOpinionHref({
          ...item.routeTarget,
          publicSlug: item.publicSlug ?? source?.publicSlug,
        }),
      };
    case "opinion_vote": {
      const { numVotes, isSeed } = item;
      const plural = isSeed
        ? m.notification_seed_opinion_votes
        : m.notification_opinion_votes;
      const singular = isSeed
        ? m.notification_seed_opinion_vote
        : m.notification_opinion_vote;
      return {
        leading: "vote",
        title:
          numVotes === 1
            ? singular()
            : plural({ count: formatAmount(numVotes) }),
        href: participantOpinionHref({
          ...item.routeTarget,
          publicSlug: item.publicSlug ?? source?.publicSlug,
        }),
      };
    }
    case "opinion_unavailable":
      return {
        leading: "link-off",
        title: m.participant_statement_unavailable(),
      };
    case "export_started":
      return { leading: "clock", title: m.notification_export_started() };
    case "export_completed":
      return {
        leading: "file-down",
        title: m.notification_export_completed(),
      };
    case "export_cancelled":
      return { leading: "circle-x", title: m.notification_export_cancelled() };
    case "import_started":
      return { leading: "clock", title: m.notification_import_started() };
    case "import_completed": {
      const conversationSlugId =
        source?.conversationSlugId ?? item.routeTarget.conversationSlugId;
      return {
        leading: "file-up",
        title: m.notification_import_completed(),
        href: conversationSlugId
          ? source?.canManage
            ? managementConversationHref(conversationSlugId)
            : participantConversationHref({
                conversationSlugId,
                publicSlug: source?.publicSlug,
              })
          : undefined,
      };
    }
    case "export_failed":
    case "import_failed":
      return {
        leading: "file-warning",
        title:
          item.type === "import_failed"
            ? m.notification_import_failed()
            : m.notification_export_failed(),
        detail: item.failureReason && failureMessages[item.failureReason](),
      };
  }
}
