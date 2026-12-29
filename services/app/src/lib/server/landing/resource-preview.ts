import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { baseLocale, locales } from "#lib/paraglide/runtime.js";
import { jpegPreview, SITE_ORIGIN } from "#lib/seo.js";
import type { UseCase } from "$components/landing/use-case-content.js";
import type { ResourcePostMeta } from "$logic/landing/resource-types.js";

import { getResourcePosts } from "./resources.js";

const authors = new Map(
  getResourcePosts({ locale: baseLocale }).map((post) => [
    post.slug,
    post.author,
  ]),
);

export function articleAuthorType(slug: string) {
  const author = authors.get(slug);
  return author === "Agora Team" || author === "Agora Citizen Network"
    ? "Organization"
    : "Person";
}

const useCaseImages = {
  organizations: "static/images/resources/ai-charter-workshop.webp",
  "communities-and-events":
    "static/images/resources/zuzalu-library-chiang-mai-event.webp",
  "civic-engagement": "src/lib/assets/use-cases/agridelo-banner.webp",
  "policy-and-research": "src/lib/assets/citizens-illustration.png",
} satisfies Record<UseCase["slug"], string>;
const directoryImage = "src/lib/assets/resources-hero-illustration.png";
export const resourceCovers = new Map(Object.entries(useCaseImages));
const files = new Set([directoryImage]);
for (const locale of locales) {
  for (const post of getResourcePosts({ locale })) {
    const path = post.image ?? post.thumbnail;
    if (path.startsWith("/images/")) files.add(`static${path}`);
  }
}
const versions = new Map<string, string>();
for (const file of files) {
  const version = createHash("sha256")
    .update(readFileSync(file))
    .digest("hex")
    .slice(0, 16);
  resourceCovers.set(version, file);
  versions.set(file, version);
}

function cover({ file, alt }: { file: string; alt: string }) {
  const version = versions.get(file);
  if (!version) throw new Error("Missing social image");
  return jpegPreview({
    path: `/share/resources/${version}.jpg`,
    alt,
  });
}

export function directoryPreview(alt: string) {
  return cover({ file: directoryImage, alt });
}

export function resourcePreview(post: ResourcePostMeta) {
  const path = post.image ?? post.thumbnail;
  if (path.startsWith("/images/"))
    return cover({ file: `static${path}`, alt: post.title });
  const url = new URL(path, SITE_ORIGIN);
  const format = /\.(jpe?g|png|webp)$/i.exec(url.pathname)?.[1].toLowerCase();
  return {
    ogImage: url.href,
    ogImageAlt: post.title,
    ogImageType: format && `image/${format === "jpg" ? "jpeg" : format}`,
  };
}
