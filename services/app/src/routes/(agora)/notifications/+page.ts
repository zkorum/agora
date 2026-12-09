import { loadProjectsMock } from "#lib/api/agora/load-projects-mock.js";

import type { PageLoad } from "./$types.js";

export const load: PageLoad = () => ({
  requiredIdentity: loadProjectsMock === undefined ? "known-device" : undefined,
});
