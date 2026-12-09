import type { InboxNotification } from "#lib/api/notifications.js";
import * as m from "#lib/paraglide/messages.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import type { NotificationItemProps } from "$ui/agora/view-types.js";

import { invitationHref } from "./organization-links.js";

type FailureReason = NonNullable<
  Extract<
    InboxNotification,
    { type: "import_failed" | "export_failed" }
  >["failureReason"]
>;
const failureMessages = {
  timeout: m.notification_timeout,
  invalid_data_format: m.notification_invalid_data_format,
  server_restart: m.notification_processing_error,
  processing_error: m.notification_processing_error,
} satisfies Record<FailureReason, () => string>;

export function presentNotification(
  item: InboxNotification,
): Pick<NotificationItemProps, "title" | "leading" | "detail" | "href"> {
  switch (item.type) {
    case "organization_invitation":
      return {
        leading: "mail",
        title: m.notification_organization_invitation({
          organization: item.organizationName,
        }),
        href: invitationHref(item.slugId),
      };
    case "new_opinion":
      return {
        leading: { username: item.username },
        title: m.notification_new_opinion({ username: item.username }),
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
            : plural({ count: formatExactAmount(numVotes) }),
      };
    }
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
