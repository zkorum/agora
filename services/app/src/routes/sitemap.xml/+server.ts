import { locales } from "#lib/paraglide/runtime.js";
import { publishedUrl } from "#lib/seo.js";
import { useCases } from "$components/landing/use-case-content.js";
import { getAllSlugs } from "$server/landing/resources.js";

export const prerender = true;

export function GET() {
  const paths = [
    "/",
    "/contribute",
    "/legal",
    "/legal/privacy",
    "/legal/terms",
    "/legal/guidelines",
    ...useCases.map(({ slug }) => `/use-cases/${slug}`),
    "/resources",
    ...getAllSlugs().map((slug) => `/resources/${encodeURIComponent(slug)}`),
    "/explore",
    "/explore/active",
    "/explore/new",
    "/explore/organizations",
  ];
  const urls = paths.flatMap((path) =>
    locales.map(
      (locale) => `<url><loc>${publishedUrl({ path, locale })}</loc></url>`,
    ),
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>`,
    { headers: { "content-type": "application/xml; charset=utf-8" } },
  );
}
