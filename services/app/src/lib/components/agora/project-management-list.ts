import { createContext, type Snippet } from "svelte";

import type { PostApiV1ProjectManagementSearchResponse } from "#lib/api/generated/types.gen.js";
import type { ManagedProject } from "#lib/api/project-management-query.js";
import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";

import {
  managementConversationHref,
  managementDraftHref,
  managementProjectSlugHref,
} from "./management-navigation.js";

export interface ProjectListFilters {
  query: string;
  search?: {
    tab: "all" | "projects" | "conversations";
    previousTop: number;
    opener?: { token: string; href: string; top: number };
  };
  visibility: "all" | ManagedProject["directoryVisibility"];
  access: "all" | ManagedProject["access"];
}

type Conversation =
  PostApiV1ProjectManagementSearchResponse["conversations"][number];

interface SearchResult {
  kind: "projects" | "conversations";
  href: string;
  title: string;
  context: string;
  draft: boolean;
  score: number;
}

export function projectManagementResults({
  projects,
  conversations,
  query,
  locale,
}: {
  projects: readonly ManagedProject[];
  conversations: readonly Conversation[];
  query: string;
  locale: string;
}) {
  const normalize = (text: string) =>
    text.trim().normalize().toLocaleLowerCase(locale);
  const needle = normalize(query);
  function relevance(text: string) {
    const value = normalize(text);
    if (value === needle) return 3;
    if (value.startsWith(needle)) return 2;
    return value.includes(needle) ? 1 : 0;
  }

  const rows: SearchResult[] = [];
  if (!needle) return rows;
  const names = new Intl.ListFormat(locale);
  const parents = new Map(
    projects.map((project) => [project.projectSlugId, project]),
  );
  for (const project of projects) {
    const score = Math.max(
      relevance(project.title),
      ...project.managingOrganizationNames.map((name) => relevance(name) / 4),
    );
    if (!score) continue;
    rows.push({
      kind: "projects",
      href: managementProjectSlugHref(project.projectSlugId),
      title: project.title,
      context: names.format(project.managingOrganizationNames),
      draft: false,
      score,
    });
  }
  for (const conversation of conversations) {
    const project = parents.get(conversation.projectSlugId);
    if (!project) continue;
    const moderator = project.access === "moderating";
    if (moderator && conversation.status === "draft") continue;
    const score = relevance(conversation.title);
    if (!score) continue;
    rows.push({
      kind: "conversations",
      href:
        conversation.status === "draft"
          ? managementDraftHref(conversation.draftSlugId)
          : managementConversationHref(
              conversation.conversationSlugId,
              moderator ? "moderation" : undefined,
            ),
      title: conversation.title,
      context: project.title,
      draft: conversation.status === "draft",
      score,
    });
  }
  return rows.sort((a, b) => b.score - a.score);
}

interface ProjectManagementList {
  openCreation?: (opener: HTMLElement) => void;
  readonly sessionRecovery: Snippet | undefined;
  readonly accountFilters: ProjectListFilters | undefined;
  readonly projects: readonly ManagedProject[] | undefined;
  readonly denied: boolean;
  readonly failed: boolean;
  readonly showRetry: boolean;
  readonly rechecking: boolean;
  readonly fetching: boolean;
  readonly login: ((target: WorkspaceLoginTarget) => void) | undefined;
  readonly loginOpener: HTMLElement | undefined;
  retry: () => Promise<{ isError: boolean }>;
}

export const [getProjectManagementList, provideProjectManagementList] =
  createContext<ProjectManagementList>();
