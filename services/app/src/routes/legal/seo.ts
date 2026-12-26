import * as m from "#lib/paraglide/messages.js";
import type { SeoData } from "#lib/seo.js";

export function legalSeo({
  canonicalPath,
  title,
}: {
  canonicalPath: string;
  title: string;
}): SeoData {
  return {
    canonicalPath,
    title: `${title} · ${m.brand_name()}`,
    description: m.meta_description(),
    ogType: "website",
  };
}
