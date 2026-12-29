import { type Locale, localizeUrl } from "#lib/paraglide/runtime.js";
import type { RouteId } from "$app/types";

export const SITE_ORIGIN = "https://www.agoracitizen.network";
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/thumbnail_2_1.png`;

export function jpegPreview({ path, alt }: { path: string; alt: string }) {
  return {
    ogImage: `${SITE_ORIGIN}${path}`,
    ogImageAlt: alt,
    ogImageType: "image/jpeg",
    ogImageWidth: 1200,
    ogImageHeight: 630,
  };
}

export function isMarketingPage(id: RouteId | null) {
  return (
    id === "/contribute" ||
    id === "/use-cases/[slug]" ||
    id === "/" ||
    id === "/resources" ||
    id === "/resources/[slug]"
  );
}

export function publishedUrl({
  path,
  locale,
}: {
  path: string;
  locale: Locale;
}) {
  const url = localizeUrl(new URL(path, SITE_ORIGIN), { locale });
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/$/, "");
  return url.href;
}

export interface SeoData {
  canonicalPath?: string;
  title: string;
  socialTitle?: string;
  description: string;
  ogType: "website" | "article";
  ogImage?: string;
  ogImageType?: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  ogImageAlt?: string;
  articleAuthor?: string;
  articleAuthorType?: "Organization" | "Person";
  articlePublishedTime?: string;
}

const socialLocales: Record<Locale, string> = {
  en: "en_US",
  fr: "fr_FR",
  de: "de_DE",
  ar: "ar_AR",
  es: "es_ES",
  fa: "fa_IR",
  he: "he_IL",
  hi: "hi_IN",
  ja: "ja_JP",
  ky: "ky_KG",
  ru: "ru_RU",
  "zh-hans": "zh_CN",
  "zh-hant": "zh_TW",
};

export function socialLocale(locale: Locale) {
  return socialLocales[locale];
}

export function structuredData({
  canonical,
  seo,
  locale,
  image,
  title,
  description,
}: {
  canonical: string;
  seo: SeoData | undefined;
  locale: Locale;
  image: string;
  title: string;
  description: string;
}) {
  const article = seo?.ogType === "article";
  if (!article && canonical !== publishedUrl({ path: "/", locale })) return;
  const publisher = {
    "@type": "Organization",
    name: "Agora Citizen Network",
    url: SITE_ORIGIN,
    logo: DEFAULT_OG_IMAGE,
  };
  return JSON.stringify({
    "@context": "https://schema.org",
    url: canonical,
    description,
    inLanguage: locale,
    publisher,
    ...(article
      ? {
          "@type": "Article",
          headline: seo.socialTitle ?? title,
          image,
          datePublished: seo.articlePublishedTime,
          author: seo.articleAuthor
            ? {
                "@type": seo.articleAuthorType,
                name: seo.articleAuthor,
              }
            : undefined,
        }
      : { "@type": "WebSite", name: title }),
  }).replaceAll("<", "\\u003c");
}
