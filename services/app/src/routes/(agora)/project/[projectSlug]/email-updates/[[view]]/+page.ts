import { error } from "@sveltejs/kit";

import { loadProjectsMock } from "#lib/api/agora/load-projects-mock.js";

import type { PageLoad } from "./$types.js";

export const load: PageLoad = () => {
  if (!loadProjectsMock) error(404);
};
