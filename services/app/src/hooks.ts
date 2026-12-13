import type { Reroute } from "@sveltejs/kit/hooks";

import { deLocalizeUrl } from "#lib/paraglide/runtime.js";

export const reroute: Reroute = (request) => {
  const path = deLocalizeUrl(request.url).pathname;
  // Published Vue frames also used /feed and nested onboarding/analysis
  // paths. Resume on the ballot; admission is always resolved afresh.
  return path.replace(
    /^\/(?:feed\/)?(conversation\/[A-Za-z0-9_-]+\/embed)(?:\/(?:analysis|onboarding(?:\/.*)?))?\/?$/,
    "/$1",
  );
};
