import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";
import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import { page } from "$app/state";

import type { WorkspaceTab } from "./conversation-settings.js";
import type { EmailUpdateActivity } from "./email-update-activity.js";
import { projectConversationHref } from "./project-conversation-navigation.js";
import { previousWorkspaceEntryMatches } from "./workspace-history.js";

const activityIdSchema = z.uuid();

// Compare the actual entry, not query order or unrelated display parameters.
// The key is only compared, never navigated to. Do not copy arbitrary URL data
// (e.g. tracking parameters or a fragment) into another history entry.
function destinationKey(url: URL) {
  const workspace = /\/project\/[^/]+\/email-updates(?:\/([^/]+))?\/?$/.exec(
    url.pathname,
  );
  if (workspace) {
    const params = readEmailUpdateParams({
      searchParams: url.searchParams,
      view: workspace[1],
    });
    return params && JSON.stringify([url.pathname, params]);
  }
  const tab = /\/draft\/[^/]+\/?$/.test(url.pathname)
    ? url.searchParams.get("tab")
    : null;
  return JSON.stringify([
    url.pathname,
    tab === "analysis" || tab === "moderation" ? tab : "setup",
    url.hash === "#email-updates",
  ]);
}

export function emailUpdatePushState(
  previous: Pick<URL, "href">,
): App.PageState {
  return { emailUpdatePrevious: destinationKey(new URL(previous.href)) };
}

export function isPreviousEmailUpdatePage(href: string) {
  const target = new URL(href, window.location.href);
  if (target.origin !== window.location.origin) return false;
  const key = destinationKey(target);
  if (!key) return false;
  return previousWorkspaceEntryMatches({
    matches: (url) => destinationKey(url) === key,
    // Initial loads, replaces and independently opened links have no marker.
    fallback: page.state.emailUpdatePrevious === key,
  });
}

export function emailUpdateReplaceOptions() {
  // Replacement changes this page but not the entry immediately behind it.
  return {
    replace: true,
    state: { emailUpdatePrevious: page.state.emailUpdatePrevious },
  };
}

interface ProjectScope {
  projectSlug: string;
  activityId?: never;
  tab?: never;
}
interface ActivityScope {
  projectSlug: string;
  activityId: string;
  tab?: WorkspaceTab;
}
type EmailUpdateScope = ProjectScope | ActivityScope;

type EmailUpdateOrigin =
  | { origin: "invalid" | "project"; scope: ProjectScope }
  | { origin: "settings"; scope: EmailUpdateScope }
  | {
      origin: "activity";
      scope: ProjectScope;
      source: ActivityScope;
      activity: EmailUpdateActivity;
    };

type EmailUpdateTab = "create" | "sent";
type EmailUpdateRoute = EmailUpdateOrigin & { via?: EmailUpdateTab };

function readEmailUpdateParams({
  searchParams,
  view,
}: {
  searchParams: Pick<URLSearchParams, "getAll">;
  view: string | undefined;
}):
  | {
      from?: "activity" | "project";
      activityId?: string;
      tab?: WorkspaceTab;
      via?: EmailUpdateTab;
    }
  | undefined {
  const ids = searchParams.getAll("activity");
  const tabs = searchParams.getAll("tab");
  const origins = searchParams.getAll("from");
  const visits = searchParams.getAll("via");
  if ([origins, tabs, ids, visits].some((values) => values.length > 1)) return;
  const from = origins.at(0);
  // Older links from the sent list used `from=sent` and settings scope.
  const via = from === "sent" ? "sent" : visits.at(0);
  if (
    (from !== undefined && !["sent", "project", "activity"].includes(from)) ||
    (from === "sent" && visits.length) ||
    (via !== undefined && via !== (view === "new" ? "sent" : "create"))
  )
    return;
  if (!ids.length) {
    if (tabs.length || from === "activity") return;
    return {
      from: from === "project" ? "project" : undefined,
      via,
    };
  }
  const id = activityIdSchema.safeParse(ids[0]);
  const tab = tabs.at(0);
  if (
    from === "project" ||
    !id.success ||
    (tab !== undefined &&
      tab !== "setup" &&
      tab !== "moderation" &&
      tab !== "analysis")
  )
    return;
  return {
    from: from === "activity" ? "activity" : undefined,
    activityId: id.data,
    tab: tab === "setup" ? undefined : tab,
    via,
  };
}

export function readEmailUpdateRoute({
  projectSlug,
  searchParams,
  activities,
  view,
}: {
  projectSlug: string;
  searchParams: Pick<URLSearchParams, "getAll">;
  activities: readonly EmailUpdateActivity[];
  view: string | undefined;
}): EmailUpdateRoute {
  const project = { projectSlug };
  const invalid = { origin: "invalid", scope: project } as const;
  const params = readEmailUpdateParams({ searchParams, view });
  if (!params) return invalid;
  const { from, activityId, tab, via } = params;
  if (!activityId)
    return {
      origin: from === "project" ? "project" : "settings",
      scope: project,
      via,
    };
  const activity = activities.find((activity) => activity.id === activityId);
  if (!activity) return invalid;
  const source: ActivityScope = { projectSlug, activityId: activity.id, tab };
  // A toolbar shortcut suggests an activity, not an audience restriction.
  return from === "activity"
    ? { origin: "activity", scope: project, source, activity, via }
    : { origin: "settings", scope: source, via };
}

// Keep the outside destination and any suggested activity separate from the
// immediate return tab. Switching back unwinds one visit, not another cycle.
export function emailUpdateWorkspaceHref({
  route,
  view,
  via,
}: {
  route: EmailUpdateRoute;
  view?: string;
  via?: EmailUpdateTab;
}) {
  return emailUpdateHref({
    ...(route.origin === "activity" ? route.source : route.scope),
    from:
      route.origin === "activity" || route.origin === "project"
        ? route.origin
        : undefined,
    view,
    via,
  });
}

export function emailUpdateBackLink({
  route,
  view,
  projectTitle,
}: {
  route: EmailUpdateRoute;
  view: string | undefined;
  projectTitle: string;
}) {
  const { scope } = route;
  if (route.origin !== "invalid") {
    const detail = view !== undefined && view !== "new";
    if (detail || route.via === "sent") {
      return {
        href: emailUpdateWorkspaceHref({
          route,
          via: detail ? route.via : undefined,
        }),
        destination: m.email_update_sent(),
        label: m.email_update_workspace_back_to_sent(),
      };
    }
    if (route.via === "create") {
      return {
        href: emailUpdateWorkspaceHref({ route, view: "new" }),
        destination: m.email_update_create(),
        label: `${m.email_update_compose_back()}: ${m.email_update_create()}`,
      };
    }
  }
  if (route.origin === "project") {
    return {
      href: emailUpdateParentHref(scope),
      destination: projectTitle,
      label: `${m.app_nav_back_project()} ${projectTitle}`,
    };
  }
  if (route.origin === "activity") {
    return {
      href: emailUpdateParentHref(route.source),
      destination: route.activity.title,
      activity: route.activity,
      label: `${m.email_update_compose_back()}: ${route.activity.title}`,
    };
  }
  const destination = scope.activityId
    ? m.conversation_settings_title()
    : m.project_detail_settings();
  return {
    href: settingsReturnHref(scope),
    destination,
    label: m.email_update_workspace_settings(),
  };
}

export function emailUpdateHref({
  projectSlug,
  activityId,
  tab,
  view,
  from,
  via,
}: EmailUpdateScope & {
  view?: string;
  from?: "project" | "activity";
  via?: EmailUpdateTab;
}) {
  const href = localizeHref(
    resolve("/(agora)/project/[projectSlug]/email-updates/[[view]]", {
      projectSlug,
      view,
    }),
  );
  const query = new URLSearchParams();
  if (activityId !== undefined) {
    query.set("activity", activityId);
    if (tab && tab !== "setup") query.set("tab", tab);
  }
  if (from) query.set("from", from);
  if (via) query.set("via", via);
  const search = query.toString();
  return search ? `${href}?${search}` : href;
}

function emailUpdateParentHref({
  projectSlug,
  activityId,
  tab,
}: EmailUpdateScope) {
  if (activityId === undefined) {
    return localizeHref(
      resolve("/(agora)/project/[projectSlug]", { projectSlug }),
    );
  }
  const href = projectConversationHref({ projectSlug, id: activityId });
  return `${href}${tab && tab !== "setup" ? `?tab=${tab}` : ""}`;
}

function settingsReturnHref(scope: EmailUpdateScope) {
  return `${emailUpdateParentHref(scope)}#email-updates`;
}

export function emailUpdateBookmarkUrl({
  current,
  scope,
  settings,
}: {
  current: Pick<URL, "href">;
  scope: EmailUpdateScope;
  settings: boolean;
}) {
  const url = new URL(current.href);
  if (scope.activityId) {
    if (scope.tab && scope.tab !== "setup")
      url.searchParams.set("tab", scope.tab);
    else url.searchParams.delete("tab");
  }
  if (settings) url.hash = "email-updates";
  return url;
}
