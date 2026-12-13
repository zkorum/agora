import type { ServerLoadEvent } from "@sveltejs/kit";

import {
  type ExploreProjectInput,
  type InitialExploreProjects,
  readExploreProjectPage,
  readExploreProjectShelves,
} from "#lib/api/explore-projects.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { readParticipantPage } from "./read-participant-page.js";

export async function loadExploreProjects({
  event: { fetch, request },
  input,
}: {
  event: ServerLoadEvent;
  input: ExploreProjectInput | undefined;
}): Promise<InitialExploreProjects | undefined> {
  if (!input) return;
  const locale = getLocale();
  if (input.kind === "shelves") {
    const { previewSize } = input;
    const page = await readParticipantPage({
      request,
      read: (signal) =>
        readExploreProjectShelves({ fetch, signal, locale, previewSize }),
    });
    return {
      kind: "shelves",
      previewSize,
      page,
      locale,
      updatedAt: Date.now(),
    };
  }
  const page = await readParticipantPage({
    request,
    read: (signal) =>
      readExploreProjectPage({ fetch, signal, locale, body: input }),
  });
  return { kind: "page", input, page, locale, updatedAt: Date.now() };
}
