import { getLocale } from "#lib/paraglide/runtime.js";
import { legalUpdate } from "$components/legal/legal-dates.js";
import { termsOfServiceContent } from "$components/legal/terms/index.i18n.js";

import { legalSeo } from "../seo.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = () => {
  const locale = getLocale();
  const selected = termsOfServiceContent[locale];
  return {
    locale,
    update: legalUpdate({ iso: "2026-10-14", locale }),
    selected,
    english: termsOfServiceContent.en,
    seo: legalSeo({
      canonicalPath: "/legal/terms",
      title: selected.termsOfService,
    }),
  };
};
