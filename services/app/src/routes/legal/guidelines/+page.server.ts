import { getLocale } from "#lib/paraglide/runtime.js";
import { guidelinesContent } from "$components/legal/guidelines/index.i18n.js";

import { legalSeo } from "../seo.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = () => {
  const locale = getLocale();
  const selected = guidelinesContent[locale];
  return {
    locale,
    selected,
    english: guidelinesContent.en,
    seo: legalSeo({
      canonicalPath: "/legal/guidelines",
      title: selected.title,
    }),
  };
};
