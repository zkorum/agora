import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type { SeoData } from "#lib/seo.js";
import { directoryPreview } from "$server/landing/resource-preview.js";
import { getResourcePosts } from "$server/landing/resources";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = () => {
  const locale = getLocale();
  const posts = getResourcePosts({ locale });
  const seo: SeoData = {
    canonicalPath: "/resources",
    title: `${m.nav_casestudies()} · ${m.brand_name()}`,
    socialTitle: m.nav_casestudies(),
    ...directoryPreview(m.nav_casestudies()),
    description: m.meta_description(),
    ogType: "website",
  };
  return { posts, seo };
};
