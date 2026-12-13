import { locales } from "#lib/paraglide/runtime.js";
import { publishedUrl } from "#lib/seo.js";
import { getAllSlugs } from "$server/landing/resources.js";

export const prerender = true;

// Keep builds independent of Fastify. The discovery pages link to live
// listings; never persist revocable project or activity links in a deploy.
export function GET() {
  const paths = [
    "/",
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
