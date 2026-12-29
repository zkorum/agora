import {
  participantConversationHref,
  participantProjectHref,
} from "$logic/agora/participant-paths.js";
import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
import {
  projectInvitationAddress,
  projectInvitationId,
} from "$logic/agora/project-publication.js";
import type { ParticipationHistoryEntry } from "$state/agora/local-participation-history.js";
import type { ProjectView } from "$ui/agora/view-types.js";
import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";

export function participationHistoryRows(
  entries: readonly ParticipationHistoryEntry[],
) {
  const activities = entries.flatMap((entry): HistoryActivityRow[] => {
    if ("conversationSlugId" in entry) {
      const { conversationSlugId, projectAddress } = entry;
      const publicSlug =
        projectAddress && !projectInvitationId(projectAddress)
          ? projectAddress
          : undefined;
      return [
        {
          ...entry,
          key: `conversation/${conversationSlugId}`,
          publicSlug,
          href: participantConversationHref({ conversationSlugId, publicSlug }),
          projectHref: projectAddress && participantProjectHref(projectAddress),
        },
      ];
    }
    return [];
  });
  const projects = entries.flatMap((entry) => {
    if (!("projectInvitationAddress" in entry)) return [];
    const {
      projectInvitationAddress: projectAddress,
      title,
      conversationCount,
      visitedAt,
      participated,
    } = entry;
    return [
      {
        title,
        projectAddress,
        visitedAt,
        participated,
        project: {
          id: projectAddress,
          title,
          description: entry.description ?? "",
          organization: entry.organization ?? "",
          conversationCount,
        } satisfies ProjectView,
        href: participantProjectHref(projectAddress),
        permanentHref:
          entry.projectSlugId &&
          participantProjectHref(projectInvitationAddress(entry.projectSlugId)),
      },
    ];
  });
  return { activities, projects };
}
export interface HistoryActivityRow {
  conversationSlugId: string;
  key: string;
  title: string;
  description?: string;
  projectTitle?: string;
  publicSlug?: string;
  projectHref?: string;
  href: string;
  kind: ConversationViewKind;
  method?: PrioritizationMethod;
  status: "open" | "closed";
  participated: boolean;
  visitedAt: number;
}
