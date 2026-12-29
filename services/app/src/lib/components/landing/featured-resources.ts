import * as m from "#lib/paraglide/messages.js";
import { localizeHref } from "#lib/paraglide/runtime.js";

const thumbnails = import.meta.glob<string>(
  [
    "/src/lib/assets/casestudy-bloquonstout.png",
    "/static/images/resources/ai-charter-workshop.webp",
    "/src/lib/assets/casestudy-unesco-mil.jpeg",
  ],
  { eager: true, import: "default", query: "?w=128&h=80&format=webp" },
);

export const featuredResources = [
  {
    slug: "bloquonstout",
    menuLabel: m.nav_resource_strike,
    thumbnail: thumbnails["/src/lib/assets/casestudy-bloquonstout.png"],
    title: m.casestudy_bloquonstout_title,
    date: m.casestudy_date_september_2025,
    month: "2025-09",
  },
  {
    slug: "ai-charter-workshop",
    menuLabel: m.nav_resource_ai_charter,
    thumbnail: thumbnails["/static/images/resources/ai-charter-workshop.webp"],
    title: m.casestudy_ai_charter_title,
    date: m.casestudy_date_september_2026,
    month: "2026-09",
  },
  {
    slug: "unesco-mil-alliance",
    menuLabel: m.nav_resource_unesco,
    thumbnail: thumbnails["/src/lib/assets/casestudy-unesco-mil.jpeg"],
    title: m.casestudy_unesco_mil_title,
    date: m.casestudy_date_october_2025,
    month: "2025-10",
  },
];

export function resourceHref(slug: string): string {
  return localizeHref(`/resources/${slug}`);
}
