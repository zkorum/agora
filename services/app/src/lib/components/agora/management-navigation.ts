import { SvelteURLSearchParams } from "svelte/reactivity";

import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import type { RouteId } from "$app/types";

export type ManagementConversationSection =
  "moderation" | "analysis" | "settings";

export const manageRoute = "/(agora)/manage";
export const managementProjectRoute =
  "/(agora)/manage/project/[projectManagementSlugId]/[[section=managementSettings]]";
export const managementDraftRoute =
  "/(agora)/manage/draft/[draftSlugId]/[[section=managementSettings]]";
export const managementConversationRoute =
  "/(agora)/manage/conversation/[conversationSlugId]/[[section=managementConversationSection]]";
export const managementEmailRoute =
  "/(agora)/manage/project/[projectManagementSlugId]/email-updates/[[view=managementEmailView]]";
export const managementEmailDetailRoute =
  "/(agora)/manage/project/[projectManagementSlugId]/email-updates/sent/[updateSlugId]";

export function isManagementRoute(id: RouteId | null) {
  return id === manageRoute || id?.startsWith(`${manageRoute}/`) === true;
}

export const manageHref = () => localizeHref(resolve(manageRoute));

export function managementProjectSlugHref(
  projectManagementSlugId: string,
  section?: "settings",
) {
  return localizeHref(
    resolve(managementProjectRoute, { projectManagementSlugId, section }),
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

export function activitySettingsHref({
  conversationSlugId,
  analysisSearch,
}: {
  conversationSlugId: string;
  analysisSearch?: string;
}) {
  const href = managementConversationHref(conversationSlugId, "settings");
  if (analysisSearch === undefined) return href;
  const search = new SvelteURLSearchParams(analysisSearch);
  search.set("from", "analysis");
  return `${href}?${search.toString()}`;
}
