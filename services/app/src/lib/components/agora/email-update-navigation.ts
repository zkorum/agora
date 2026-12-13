import type { ProjectEmailUpdateScope } from "#lib/api/project-email-update.js";
import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import { page } from "$app/state";

import {
  managementEmailDetailRoute,
  managementEmailRoute,
} from "./management-navigation.js";
import { previousWorkspaceEntryMatches } from "./workspace-history.js";

export function isPreviousEmailUpdatePage(href: string) {
  const target = new URL(href, location.origin);
  if (target.origin !== location.origin) return false;
  const previous = page.state.previousScreen;
  return previousWorkspaceEntryMatches({
    matches: (url) => url.href === target.href,
    fallback:
      previous !== undefined &&
      new URL(previous.href, location.origin).href === target.href,
  });
}

export function liveEmailUpdateBookmark({
  projectManagementSlugId,
  searchParams,
  view,
}: {
  projectManagementSlugId: string;
  searchParams: Pick<URLSearchParams, "getAll">;
  view: string | undefined;
}):
  | {
      scope: ProjectEmailUpdateScope;
      suggestedConversationSlugId?: string;
    }
  | undefined {
  const fixed = searchParams.getAll("activity");
  const suggested = searchParams.getAll("suggest");
  if (
    fixed.length + suggested.length > 1 ||
    (suggested.length > 0 && view !== "new")
  )
    return;
  const slug = fixed.at(0) ?? suggested.at(0);
  if (slug !== undefined && !/^[A-Za-z0-9_-]{1,10}$/.test(slug)) return;
  return {
    scope: { projectManagementSlugId, conversationSlugId: fixed.at(0) },
    suggestedConversationSlugId: suggested.at(0),
  };
}

export function emailUpdateHref({
  projectManagementSlugId,
  conversationSlugId,
  view,
  suggested = false,
}: {
  projectManagementSlugId: string;
  conversationSlugId?: string;
  view?: string;
  suggested?: boolean;
}) {
  const href = localizeHref(
    view !== undefined && view !== "new"
      ? resolve(managementEmailDetailRoute, {
          projectManagementSlugId,
          updateSlugId: view,
        })
      : resolve(managementEmailRoute, {
          projectManagementSlugId,
          view: view === "new" ? view : undefined,
        }),
  );
  if (!conversationSlugId) return href;
  const query = new URLSearchParams({
    [suggested ? "suggest" : "activity"]: conversationSlugId,
  });
  return `${href}?${query}`;
}
