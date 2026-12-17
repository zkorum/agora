import {
  participantConversationHref,
  participantProjectHref,
} from "$logic/agora/participant-paths.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
import type { ParticipationHistoryEntry } from "$state/agora/local-participation-history.js";
import type {
  ConversationViewKind,
  ProjectView,
} from "$ui/agora/view-types.js";

export function participationHistoryRows({
  entries,
  invitationProjectHref,
}: {
  entries: readonly ParticipationHistoryEntry[];
  invitationProjectHref: (slug: string) => string | undefined;
}) {
  const activities = entries.flatMap((entry): HistoryActivityRow[] => {
    if ("conversationSlugId" in entry) {
      const { conversationSlugId } = entry;
      return [
        {
          ...entry,
          key: `conversation/${conversationSlugId}`,
          href: participantConversationHref({ conversationSlugId }),
          projectHref: entry.publicProjectSlug
            ? participantProjectHref(entry.publicProjectSlug)
            : invitationProjectHref(conversationSlugId),
        },
      ];
    }
    return [];
  });
  const invitationProjects = entries.flatMap((entry) => {
    if (!("projectInvitationAddress" in entry)) return [];
    const {
      projectInvitationAddress,
      title,
      conversationCount,
      visitedAt,
      participated,
    } = entry;
    return [
      {
        title,
        projectAddress: projectInvitationAddress,
        visitedAt,
        participated,
        project: {
          id: projectInvitationAddress,
          title,
          description: entry.description ?? "",
          organization: entry.organization ?? "",
          conversationCount,
        } satisfies ProjectView,
        href: participantProjectHref(projectInvitationAddress),
      },
    ];
  });
  return { activities, projects: invitationProjects };
}
export interface HistoryActivityRow {
  conversationSlugId: string;
  key: string;
  title: string;
  description?: string;
  projectTitle?: string;
  projectDirectoryVisibility?: "listed" | "unlisted";
  projectHref?: string;
  href: string;
  kind: ConversationViewKind;
  method?: PrioritizationMethod;
  status: "open" | "closed";
  participated: boolean;
  visitedAt: number;
}
