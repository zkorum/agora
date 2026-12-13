import type { Query, QueryClient } from "@tanstack/svelte-query";

import type { DraftResolution } from "./draft-cache.js";
import type { PostApiV1ProjectManagementNavigationResponse } from "./generated/types.gen.js";
import { projectManagementNavigationKey } from "./project-management-cache.js";

export const managementMethodKey = "management-conversation-method";

export function retireActivityRead({
  cache,
  query,
}: {
  cache: QueryClient;
  query: Query;
}) {
  const { queryKey, meta } = query;
  if (queryKey[0] !== managementMethodKey && !meta?.managedDraftSlugId) {
    query.reset();
    return;
  }
  // Keep the bookmark's update counter: editors use isFetchedAfterMount to
  // distinguish a fresh denial from a cached result during route changes.
  void cache.cancelQueries({ queryKey, exact: true });
  cache.setQueryData(
    queryKey,
    queryKey[0] === managementMethodKey
      ? "unavailable"
      : { kind: "unavailable" },
  );
}

type Unavailable = (projectManagementSlugId: string) => boolean;

function includesSlug(slugs: ReadonlySet<string>) {
  return (slug: unknown, all = false) =>
    typeof slug === "string" && (all || slugs.has(slug));
}

interface BookmarkRead {
  userId: string;
  moderation: boolean;
  denials: Unavailable[];
}

// A first bookmark read doesn't know its project until the reply arrives.
// Only apply revocations during that read, never a stale translated list.
const pending = new WeakMap<QueryClient, Set<BookmarkRead>>();

export function watchProjectAccess({
  cache,
  userId,
  moderation = false,
}: {
  cache: QueryClient;
  userId: string;
  moderation?: boolean;
}) {
  const reads = pending.get(cache) ?? new Set<BookmarkRead>();
  const read: BookmarkRead = { userId, moderation, denials: [] };
  reads.add(read);
  pending.set(cache, reads);
  return {
    revoked: (id: string) => read.denials.some((denied) => denied(id)),
    finish: () => reads.delete(read),
  };
}

export function clearUnavailableActivities({
  cache,
  userId,
  unavailable,
  moderationUnavailable,
  revokeAll,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: Unavailable;
  moderationUnavailable?: Unavailable;
  revokeAll?: "management" | "both";
}) {
  for (const read of pending.get(cache) ?? []) {
    const denied = read.moderation ? moderationUnavailable : unavailable;
    if (read.userId === userId && denied) read.denials.push(denied);
  }
  const drafts = new Set<string>();
  const conversations = new Set<string>();
  const moderation = new Set<string>();
  // Collect relationships before clearing anything: translated reads, previews
  // and reports may have no project ID of their own.
  for (const [
    [, , id],
    navigation,
  ] of cache.getQueriesData<PostApiV1ProjectManagementNavigationResponse | null>(
    {
      queryKey: [projectManagementNavigationKey, userId],
    },
  )) {
    if (!navigation || typeof id !== "string" || !unavailable(id)) continue;
    for (const row of navigation.conversations) {
      if (row.status === "draft") drafts.add(row.draftSlugId);
      else {
        conversations.add(row.conversationSlugId);
        if (moderationUnavailable?.(id)) moderation.add(row.conversationSlugId);
      }
    }
  }
  // Both a resolved bookmark and Setup identify the project. Either query
  // can outlive the other when moving between sections.
  const accountQueries = cache.getQueryCache().findAll({
    predicate: ({ meta }) => meta?.privateResultsUserId === userId,
  });
  for (const {
    meta,
    state: { data },
  } of accountQueries) {
    const slug =
      meta?.managedConversationSlugId ?? meta?.moderatedConversationSlugId;
    if (
      typeof slug !== "string" ||
      !data ||
      typeof data !== "object" ||
      !("projectManagementSlugId" in data) ||
      typeof data.projectManagementSlugId !== "string"
    )
      continue;
    if (unavailable(data.projectManagementSlugId)) conversations.add(slug);
    if (moderationUnavailable?.(data.projectManagementSlugId))
      moderation.add(slug);
  }
  for (const [, result] of cache.getQueriesData<DraftResolution>({
    predicate: ({ meta }) =>
      meta?.privateResultsUserId === userId && !!meta.managedDraftSlugId,
  })) {
    if (
      result?.kind === "draft" &&
      unavailable(result.draft.projectManagementSlugId)
    )
      drafts.add(result.draft.draftSlugId);
  }
  // Reports and previews can outlive their parent query. A complete denial
  // covers them even when the project association is no longer cached.
  const lostDraft = includesSlug(drafts);
  const lostManagement = includesSlug(conversations);
  const lostModeration = includesSlug(moderation);
  for (const query of accountQueries) {
    const { meta } = query;
    // Bookmark reads check their own project on resolution.
    const dependent = query.queryKey[0] !== managementMethodKey;
    if (
      !lostDraft(meta?.managedDraftSlugId) &&
      !lostDraft(meta?.previewDraftSlugId, revokeAll !== undefined) &&
      !lostManagement(
        meta?.managedConversationSlugId,
        dependent && revokeAll !== undefined,
      ) &&
      !lostModeration(
        meta?.moderatedConversationSlugId,
        dependent && revokeAll === "both",
      )
    )
      continue;
    retireActivityRead({ cache, query });
  }
}
