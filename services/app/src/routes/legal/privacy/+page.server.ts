import { getLocale } from "#lib/paraglide/runtime.js";
import { legalUpdate } from "$components/legal/legal-dates.js";
import {
  type PrivacyPolicyContent,
  privacyPolicyContent,
} from "$components/legal/privacy/index.i18n.js";

import { legalSeo } from "../seo.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = () => {
  const locale = getLocale();
  const selected: PrivacyPolicyContent = privacyPolicyContent[locale];
  const english: PrivacyPolicyContent = privacyPolicyContent.en;
  return {
    locale,
    update: legalUpdate({ iso: "2026-12-21", locale }),
    selected,
    english,
    seo: legalSeo({ canonicalPath: "/legal/privacy", title: selected.title }),
  };
};
