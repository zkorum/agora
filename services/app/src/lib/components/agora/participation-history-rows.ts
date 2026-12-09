import { setupPrioritizationMethod } from "#lib/api/agora/conversation-setup.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import {
  participantConversationHref,
  participantProjectHref,
} from "$logic/agora/participant-paths.js";
import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
import type { ParticipationHistoryEntry } from "$state/agora/local-participation-history.js";
import type { WorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
import type { ProjectView } from "$ui/agora/view-types.js";

import { participantProjectContent } from "./participant-project-presentation.js";

// Resolve participant-visible destinations, not facilitator drafts or private workspace details.
export function participationHistoryRows({
  workspace,
  entries,
}: {
  workspace: WorkspaceProjects;
  entries: readonly ParticipationHistoryEntry[];
}) {
  const projectVisits = new Map<
    string,
    { visitedAt: number; participated: boolean }
  >();
  const activities = entries.flatMap(
    ({ projectSlug, conversationId, visitedAt, participated }) => {
      const project = workspace.getParticipantProject(projectSlug);
      if (!project) return [];
      const conversation =
        conversationId === undefined
          ? undefined
          : workspace.getParticipantConversation({
              projectSlug,
              conversationId,
            });
      if (conversationId !== undefined && !conversation) return [];
      const prior = projectVisits.get(projectSlug);
      projectVisits.set(projectSlug, {
        visitedAt: Math.max(prior?.visitedAt ?? visitedAt, visitedAt),
        participated: participated || prior?.participated === true,
      });
      if (!conversation) return [];
      const report =
        conversation.setup.conversationType === "polis"
          ? workspace.getParticipantPolisAnalysis(conversation)?.current
          : undefined;
      return [
        {
          projectSlug,
          conversationId: conversation.id,
          title:
            conversation.setup.title.trim() ||
            m.project_workspace_activity_untitled(),
          description: conversation.setup.description,
          projectTitle: participantProjectContent(project).title,
          projectDirectoryVisibility: project.directoryVisibility,
          projectHref: `${participantProjectHref(projectSlug)}?from=history&tab=activities`,
          href: `${participantConversationHref({ projectSlug, conversationId: conversation.id })}?from=history`,
          kind: conversation.setup.conversationType,
          method: setupPrioritizationMethod(conversation.setup),
          status: conversation.status,
          metrics: report && {
            opinions: report.opinions.length,
            participants: report.participantCount,
          },
          participated,
          visitedAt,
        },
      ];
    },
  );
  const names = new Intl.ListFormat(getLocale());
  const projects = Array.from(projectVisits).flatMap(([slug, visit]) => {
    const project = workspace.getParticipantProject(slug);
    if (!project) return [];
    const { title, body } = participantProjectContent(project);
    const { activityCount, createdAt, weeklyParticipantCount } =
      workspace.getParticipantProjectMetrics(slug);
    return [
      {
        ...visit,
        title,
        createdAt,
        weeklyParticipantCount,
        credits: project.credits,
        project: {
          id: slug,
          title,
          description: getProjectBodyExcerpt(body),
          organization: names.format(project.credits.map(({ name }) => name)),
          coverImageSrc: project.headerBackgroundImageSrc,
          directoryVisibility: project.directoryVisibility,
          conversationCount: activityCount,
        } satisfies ProjectView,
        href: `${participantProjectHref(slug)}?from=history`,
      },
    ];
  });
  return { activities, projects };
}

export type HistoryActivityRow = ReturnType<
  typeof participationHistoryRows
>["activities"][number];
