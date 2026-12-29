import type { PostApiV1NotificationInboxData } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type { Notifications } from "$state/agora/notifications.svelte.js";
import type { IconName } from "$ui/shared/view-types.js";

import { eventPresentation } from "./notification-presentation.js";

type Request = PostApiV1NotificationInboxData["body"];
type SearchType = NonNullable<Request["searchTypes"]>[number];

interface Suggestion {
  scope: NonNullable<Notifications["scope"]>;
  icon: IconName;
  rank: number;
}

export function notificationSuggestions(inbox: Notifications) {
  const normalize = (value: string) => value.toLocaleLowerCase(getLocale());
  const query = normalize(inbox.search.trim());
  const suggestions = new Map<string, Suggestion>();
  if (!query) return [];
  function add({
    projectSlugId,
    projectTitle,
    conversationSlugId,
    conversationTitle,
    conversationType,
  }: Notifications["suggestions"][number]) {
    const project = normalize(projectTitle);
    const matchesProject = project.includes(query);
    if (matchesProject)
      suggestions.set(`project:${projectSlugId}`, {
        scope: { projectSlugId, projectTitle },
        icon: "folder",
        rank: project === query ? 0 : 1,
      });
    if (!conversationSlugId || !conversationTitle) return;
    const conversation = normalize(conversationTitle);
    const direct = conversation.includes(query);
    if (!matchesProject && !direct) return;
    const key = `conversation:${conversationSlugId}`;
    const previous = suggestions.get(key);
    suggestions.set(key, {
      scope: {
        projectSlugId,
        projectTitle,
        conversationSlugId,
        conversationTitle,
      },
      icon: conversationType ?? previous?.icon ?? "message",
      rank: conversation === query ? 0 : direct ? 1 : 2,
    });
  }
  for (const item of inbox.items) {
    const source = inbox.sources.get(item.slugId);
    if (!source) continue;
    add({
      ...source,
      conversationType:
        item.type === "activity_summary"
          ? item.conversationType
          : source.prioritizationType
            ? "prioritizing"
            : undefined,
    });
  }
  for (const suggestion of inbox.suggestions) add(suggestion);
  return Array.from(suggestions.values())
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 12);
}

export function notificationSearchTypes(term: string | undefined) {
  if (!term) return undefined;
  const normalize = (value: string) =>
    value
      .toLocaleLowerCase(getLocale())
      .replace(/[\s\p{P}]+/gu, " ")
      .trim();
  const query = normalize(term);
  if (!query || /\p{N}/u.test(query)) return undefined;
  const words = query.split(" ");
  const types: SearchType[] = [];
  function add(type: SearchType, ...labels: string[]) {
    const text = normalize(labels.join(" "));
    if (words.every((word) => text.includes(word))) types.push(type);
  }
  const counts = { count: 2 };
  const moderation = m.moderation_section();
  const contributions = m.notification_filter_contributions();
  add(
    "review",
    moderation,
    m.notification_pending(counts),
    m.notification_pending({ count: 1 }),
  );
  add(
    "milestone",
    m.notification_filter_milestones(),
    m.notification_participants(counts),
    m.notification_participants({ count: 1 }),
  );
  add(
    "new_statements",
    contributions,
    m.notification_new_statements(counts),
    m.notification_new_opinion({ username: "" }),
  );
  add(
    "edited_statements",
    contributions,
    m.notification_updated_statements(counts),
  );
  add(
    "new_responses",
    contributions,
    m.notification_new_responses(counts),
    m.notification_new_response({ username: "" }),
  );
  add(
    "edited_responses",
    contributions,
    m.notification_updated_responses(counts),
  );
  add("approved", moderation, m.notification_contribution_approved());
  add("rejected", moderation, m.notification_contribution_rejected());
  add("moved", moderation, m.notification_contribution_moved());
  add("restored", moderation, m.notification_contribution_restored());
  add(
    "participant_moderation",
    moderation,
    m.participant_moderation_notice_lift(),
    m.participant_moderation_notice_posts(),
    m.participant_moderation_notice_all(),
  );
  add(
    "opinion_vote",
    m.notification_filter_votes(),
    m.notification_opinion_votes({ count: "" }),
    m.notification_opinion_vote(),
  );
  add(
    "follow_up_published",
    m.notification_filter_follow_ups(),
    m.notification_follow_up_published(),
  );
  add("export_started", m.notification_export_started());
  add("export_completed", m.notification_export_completed());
  add("export_failed", m.notification_export_failed());
  add("export_cancelled", m.notification_export_cancelled());
  add("import_started", m.notification_import_started());
  add("import_completed", m.notification_import_completed());
  add("import_failed", m.notification_import_failed());
  add("membership", m.notification_join({ organization: "" }));
  add("ownership", m.notification_co_own({ project: "" }));
  for (const [key, event] of Object.entries(eventPresentation)) {
    if (isEventKind(key)) add(key, event.title());
  }
  return types.length ? types : undefined;
}

function isEventKind(value: string): value is keyof typeof eventPresentation {
  return Object.hasOwn(eventPresentation, value);
}
