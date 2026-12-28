import { SvelteURLSearchParams } from "svelte/reactivity";

import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import type { RouteId } from "$app/types";

export type ManagementConversationSection =
  "moderation" | "analysis" | "settings";

export const manageRoute = "/(agora)/manage";
export const managementProjectRoute =
  "/(agora)/manage/project/[projectSlugId]/[[section=managementSettings]]";
export const managementDraftRoute =
  "/(agora)/manage/draft/[draftSlugId]/[[section=managementSettings]]";
export const managementConversationRoute =
  "/(agora)/manage/activity/[conversationSlugId]/[[section=managementConversationSection]]";
export const managementEmailRoute =
  "/(agora)/manage/project/[projectSlugId]/email-updates/[[view=managementEmailView]]";
export const managementEmailDetailRoute =
  "/(agora)/manage/project/[projectSlugId]/email-updates/sent/[updateSlugId]";

export function isManagementRoute(id: RouteId | null) {
  return id === manageRoute || id?.startsWith(`${manageRoute}/`) === true;
}

export const manageHref = () => localizeHref(resolve(manageRoute));

export function managementProjectSlugHref(
  projectSlugId: string,
  section?: "settings",
) {
  return localizeHref(
    resolve(managementProjectRoute, { projectSlugId, section }),
  );
}

export function managementDraftHref(draftSlugId: string, section?: "settings") {
  return localizeHref(resolve(managementDraftRoute, { draftSlugId, section }));
}

export function managementConversationHref(
  conversationSlugId: string,
  section?: ManagementConversationSection,
) {
  return localizeHref(
    resolve(managementConversationRoute, { conversationSlugId, section }),
  );
}

export function moderationContributionHash(contributionSlugId: string) {
  return `#contribution-${encodeURIComponent(contributionSlugId)}`;
}

export function moderationQueueHref({
  conversationSlugId,
  filter,
  contributionSlugId,
}: {
  conversationSlugId: string;
  filter: "pending" | "visible";
  contributionSlugId?: string;
}) {
  const href = managementConversationHref(conversationSlugId, "moderation");
  const hash = contributionSlugId
    ? moderationContributionHash(contributionSlugId)
    : "";
  return `${href}?filter=${filter}${hash}`;
}

export function managementConversationTab({
  section,
  url,
}: {
  section: string | undefined;
  url: { searchParams: Pick<URLSearchParams, "get"> };
}): "setup" | "analysis" | "moderation" {
  const tab = section === "settings" ? url.searchParams.get("from") : section;
  return tab === "analysis" || tab === "moderation" ? tab : "setup";
}

interface ActivitySettingsLocation {
  conversationSlugId: string;
  tab: ReturnType<typeof managementConversationTab>;
  search: string;
}

export function activitySettingsHref({
  conversationSlugId,
  tab,
  search,
}: ActivitySettingsLocation) {
  const href = managementConversationHref(conversationSlugId, "settings");
  if (tab === "setup") return href;
  const params = new SvelteURLSearchParams(tab === "analysis" ? search : "");
  params.set("from", tab);
  return `${href}?${params.toString()}`;
}

export function activitySettingsParentHref({
  conversationSlugId,
  tab,
  search,
}: ActivitySettingsLocation) {
  const href = managementConversationHref(
    conversationSlugId,
    tab === "setup" ? undefined : tab,
  );
  if (tab !== "analysis") return href;
  const params = new SvelteURLSearchParams(search);
  params.delete("from");
  params.delete("surveyQuestion");
  params.delete("surveyVersion");
  const query = params.toString();
  return query ? `${href}?${query}` : href;
}
