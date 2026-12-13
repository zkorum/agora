import type { ServerLoadEvent } from "@sveltejs/kit";

import { readOrganizationPage } from "#lib/api/organization-pages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { readParticipantPage } from "./read-participant-page.js";

export async function loadOrganizationPage({
  event: { request, fetch, params },
  query,
}: {
  event: ServerLoadEvent;
  query: string;
}) {
  const locale = getLocale();
  const input = {
    locale,
    organizationHandle: params.organizationSlug,
    query,
  };
  const page = await readParticipantPage({
    request,
    read: (signal) => readOrganizationPage({ ...input, signal, fetch }),
  });
  return { ...input, page, updatedAt: Date.now() };
}
