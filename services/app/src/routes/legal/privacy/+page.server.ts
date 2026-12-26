import { getLocale } from "#lib/paraglide/runtime.js";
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
    selected,
    english,
    seo: legalSeo({ canonicalPath: "/legal/privacy", title: selected.title }),
  };
};
