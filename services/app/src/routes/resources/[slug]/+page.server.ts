import { error } from "@sveltejs/kit";

import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type { SeoData } from "#lib/seo.js";
import {
  articleAuthorType,
  resourcePreview,
} from "$server/landing/resource-preview.js";
import { getAllSlugs, getResourcePost } from "$server/landing/resources";

import type { EntryGenerator, PageServerLoad } from "./$types";

export const prerender = true;

export const entries: EntryGenerator = () => {
  return getAllSlugs().map((slug) => ({ slug }));
};

export const load: PageServerLoad = async ({ params }) => {
  const locale = getLocale();
  const post = await getResourcePost({ slug: params.slug, locale });

  if (!post) {
    error(404, m.resources_post_not_found());
  }

  const seo: SeoData = {
    canonicalPath: `/resources/${post.slug}`,
    title: post.title,
    description: post.description,
    ogType: "article",
    ...resourcePreview(post),
    articleAuthor: post.author,
    articleAuthorType: articleAuthorType(post.slug),
    articlePublishedTime: post.date.toISOString(),
  };

  return { post, seo };
};
