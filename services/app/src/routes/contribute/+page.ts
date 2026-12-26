import * as m from "#lib/paraglide/messages.js";

import type { PageLoad } from "./$types.js";

export const prerender = true;

export const load: PageLoad = () => ({
  seo: {
    canonicalPath: "/contribute",
    title: m.contribute_heading(),
    description: m.contribute_intro(),
    ogType: "website",
  },
});
