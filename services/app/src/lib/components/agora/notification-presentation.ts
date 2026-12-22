import type { PostApiV1NotificationInboxResponse } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";
import {
  participantConversationHref,
  participantOpinionHref,
} from "$logic/agora/participant-paths.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import type { Notifications } from "$state/agora/notifications.svelte.js";
import type { NotificationItemProps } from "$ui/agora/view-types.js";

import { exportFailureMessages } from "./conversation-export-presentation.js";

type InboxNotification =
  PostApiV1NotificationInboxResponse["notificationList"][number];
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

export function isExportNotification(
  item: InboxNotification,
): item is Extract<InboxNotification, { routeTarget: { type: "export" } }> {
  return "routeTarget" in item && item.routeTarget.type === "export";
}

export function resolveExportNotification({
  inbox,
  token,
}: {
  inbox: Notifications | undefined;
  token: string | undefined;
}) {
  if (!inbox || !token) return;
  const row = inbox.resolveOpener(token);
  const item = inbox.items.find((entry) => entry.slugId === row);
  return item && isExportNotification(item) ? item : undefined;
}

function mappingConversation(
  title: string | undefined,
): NotificationItemProps["conversation"] {
  return title ? { kind: "polis", title } : undefined;
}

export function presentNotification(
  item: InboxNotification,
): Pick<
  NotificationItemProps,
  "title" | "linkLabel" | "leading" | "detail" | "href" | "conversation"
> {
  switch (item.type) {
    case "follow_up_published": {
      const title = m.notification_follow_up_published();
      return {
        leading: "bell",
        title,
        linkLabel: item.target
          ? `${title} ${item.target.conversationTitle}`
          : undefined,
        detail:
          item.target?.conversationTitle ??
          m.participant_conversation_not_found(),
        href: item.target
          ? participantConversationHref(item.target)
          : undefined,
      };
    }
    case "participant_moderation":
      return {
        leading: item.restriction === "lifted" ? "circle-check" : "bell",
        title: participantModerationTitles[item.restriction](),
        detail:
          item.scope === "project"
            ? m.participant_moderation_notice_project({ title: item.title })
            : m.participant_moderation_notice_activity({ title: item.title }),
      };
    case "contribution_decision": {
      if (!item.target)
        return {
          leading: "bell",
          title: m.notification_contribution_unavailable(),
        };
      const { decision, conversationTitle } = item.target;
      return {
        leading:
          decision === "approved" || decision === "restored"
            ? "circle-check"
            : "bell",
        title: decisionTitles[decision](),
        detail: conversationTitle,
        href: `${participantConversationHref(item.target)}#decision-${encodeURIComponent(item.slugId)}`,
      };
    }
    case "new_opinion":
      return {
        leading: { username: item.username },
        title: m.notification_new_opinion({ username: item.username }),
        conversation: mappingConversation(item.conversationTitle),
        href: participantOpinionHref({
          ...item.routeTarget,
          publicSlug: item.publicSlug,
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
        conversation: mappingConversation(item.conversationTitle),
        title:
          numVotes === 1
            ? singular()
            : plural({ count: formatExactAmount(numVotes) }),
        href: participantOpinionHref({
          ...item.routeTarget,
          publicSlug: item.publicSlug,
        }),
      };
    }
    case "opinion_unavailable":
      return { leading: "bell", title: m.participant_statement_unavailable() };
    case "export_started":
      return { leading: "history", title: m.notification_export_started() };
    case "export_completed":
      return {
        leading: "circle-check",
        title: m.notification_export_completed(),
      };
    case "export_cancelled":
      return { leading: "close", title: m.notification_export_cancelled() };
    case "import_started":
      return { leading: "history", title: m.notification_import_started() };
    case "import_completed":
      return {
        leading: "circle-check",
        title: m.notification_import_completed(),
      };
    case "export_failed":
    case "import_failed":
      return {
        leading: "bell",
        title:
          item.type === "import_failed"
            ? m.notification_import_failed()
            : m.notification_export_failed(),
        detail: item.failureReason && failureMessages[item.failureReason](),
      };
  }
}
