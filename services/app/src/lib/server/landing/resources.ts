import matter from "gray-matter";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import * as m from "#lib/paraglide/messages.js";
import {
  baseLocale,
  type locales,
  localizeHref,
  toLocale,
} from "#lib/paraglide/runtime.js";
import { SITE_ORIGIN } from "#lib/seo.js";
import {
  comparisonMessages,
  comparisonSlug,
} from "$components/landing/faq-comparison-content.js";
import {
  type ResourcePost,
  type ResourcePostMeta,
  resourceTypes,
} from "$logic/landing/resource-types.js";
import { parseResourceDate } from "$logic/shared/resource-date";

type Locale = (typeof locales)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function prepareResourceLink({
  properties,
  children,
  locale,
}: {
  properties: Record<string, unknown>;
  children: unknown[];
  locale: Locale;
}): void {
  const { href } = properties;
  if (typeof href !== "string" || properties.download !== undefined) return;
  let url: URL;

  try {
    url = new URL(href, SITE_ORIGIN);
  } catch {
    return;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return;
  if (url.origin !== SITE_ORIGIN) {
    properties.target = "_blank";
    properties.rel = ["noopener", "noreferrer"];
    properties["aria-description"] = m.project_credits_external_hint(
      {},
      { locale },
    );
    children.push({ type: "text", value: "\u00a0" });
    children.push({
      type: "element",
      tagName: "span",
      properties: {
        ariaHidden: "true",
        className: "icon-[lucide--external-link] size-[0.9em] align-[-0.05em]",
      },
      children: [],
    });
    return;
  }

  if (
    url.pathname !== "/home" &&
    !/^\/(resources|activity|project)\/[^/]/.test(url.pathname)
  ) {
    return;
  }

  properties.href = localizeHref(href, { locale });
}

function localizeResourceLinks({
  node,
  locale,
}: {
  node: unknown;
  locale: Locale;
}): void {
  if (!isRecord(node)) return;

  if (node.type === "element" && node.tagName === "a") {
    const properties = node.properties;
    if (isRecord(properties) && Array.isArray(node.children)) {
      prepareResourceLink({ properties, children: node.children, locale });
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      localizeResourceLinks({ node: child, locale });
    }
  }
}

function rehypeLocalizeResourceLinks({ locale }: { locale: Locale }) {
  return (tree: unknown): void => {
    localizeResourceLinks({ node: tree, locale });
  };
}

const markdownFiles = import.meta.glob<string>(
  ["/src/lib/posts/**/*.md", "!/src/lib/posts/README.md"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

interface ResourceSource {
  readonly meta: ResourcePostMeta;
  readonly markdown: string;
}

function parseResourceMeta({
  data,
  slug,
}: {
  data: unknown;
  slug: string;
}): ResourcePostMeta {
  if (!isRecord(data)) throw new TypeError("Expected a frontmatter object");
  const { title, description, author, date, thumbnail, image } = data;

  const type = resourceTypes.find((candidate) => candidate === data.type);
  if (type === undefined) {
    throw new TypeError("Expected a valid resource type");
  }
  if (
    typeof title !== "string" ||
    typeof description !== "string" ||
    typeof author !== "string" ||
    typeof thumbnail !== "string" ||
    thumbnail.trim() === "" ||
    (image !== undefined && (typeof image !== "string" || image.trim() === ""))
  ) {
    throw new TypeError(
      "Expected text in title, description and author, and non-empty image paths when provided",
    );
  }

  return {
    slug,
    type,
    title,
    description,
    author,
    date: parseResourceDate(date),
    thumbnail,
    image,
  };
}

function loadResourceSources() {
  const byLocale = new Map<Locale, Map<string, ResourceSource>>();
  for (const [path, raw] of Object.entries(markdownFiles)) {
    const [, localeSegment, slug] =
      /^\/src\/lib\/posts\/([^/]+)\/([^/]+)\.md$/.exec(path) ?? [];
    const locale = toLocale(localeSegment);
    if (!locale || !slug) {
      throw new Error(`Invalid resource path: ${path}`);
    }

    try {
      const { data, content: markdown } = matter(raw);
      const source = { meta: parseResourceMeta({ data, slug }), markdown };
      let posts = byLocale.get(locale);
      if (!posts) {
        posts = new Map();
        byLocale.set(locale, posts);
      }
      posts.set(slug, source);
    } catch (cause) {
      throw new Error(`Invalid resource: ${path}`, { cause });
    }
  }
  return byLocale;
}

const resourceSources = loadResourceSources();

function comparisonMeta(locale: Locale): ResourcePostMeta {
  const { title, description } = comparisonMessages[locale];
  return {
    slug: comparisonSlug,
    type: "comparison",
    title,
    description,
    author: "Agora Citizen Network",
    date: new Date("2026-12-28T00:00:00Z"),
    thumbnail: "/images/agora-vs-polis.png",
    image: undefined,
  };
}

export function getResourcePosts({
  locale,
}: {
  locale: Locale;
}): ResourcePostMeta[] {
  const posts = new Map(resourceSources.get(locale));
  for (const [slug, source] of resourceSources.get(baseLocale) ?? []) {
    if (!posts.has(slug)) posts.set(slug, source);
  }
  return [
    comparisonMeta(locale),
    ...Array.from(posts.values(), ({ meta }) => meta),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function renderResourceMarkdown({
  markdown,
  locale,
}: {
  markdown: string;
  locale: Locale;
}): Promise<string> {
  const result = await unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeLocalizeResourceLinks, { locale })
    .use(rehypeStringify)
    .process(markdown);

  return String(result);
}

export async function getResourcePost({
  slug,
  locale,
}: {
  slug: string;
  locale: Locale;
}): Promise<ResourcePost | null> {
  if (slug === comparisonSlug)
    return { ...comparisonMeta(locale), content: "" };
  const source =
    resourceSources.get(locale)?.get(slug) ??
    resourceSources.get(baseLocale)?.get(slug);
  if (!source) return null;

  return {
    ...source.meta,
    content: await renderResourceMarkdown({
      markdown: source.markdown,
      locale,
    }),
  };
}

export function getAllSlugs(): string[] {
  const slugs = new Set<string>([comparisonSlug]);
  for (const posts of resourceSources.values()) {
    for (const slug of posts.keys()) slugs.add(slug);
  }
  return [...slugs];
}
