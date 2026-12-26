import { getLocale } from "#lib/paraglide/runtime.js";
import { legalTranslations } from "$components/legal/index.i18n.js";

import type { PageServerLoad } from "./$types.js";
import { legalSeo } from "./seo.js";

export const load: PageServerLoad = () => {
  const content = legalTranslations[getLocale()];
  return {
    content,
    seo: legalSeo({ canonicalPath: "/legal", title: content.title }),
  };
};
