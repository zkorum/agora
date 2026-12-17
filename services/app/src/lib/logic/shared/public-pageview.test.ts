import { expect, it } from "vitest";

import { publicPageviewUrl } from "./public-pageview.js";

const page = {
  origin: "https://www.agoracitizen.network",
  status: 200,
  locale: "fr",
  post: { slug: "facilitation-guide" },
};

it("only counts published content on the public site", () => {
  const article = {
    ...page,
    routeId: "/resources/[slug]",
  } satisfies Parameters<typeof publicPageviewUrl>[0];
  expect(publicPageviewUrl(article)).toBe(
    `${page.origin}/fr/resources/facilitation-guide`,
  );
  expect(publicPageviewUrl({ ...article, status: 404 })).toBeUndefined();
  expect(
    publicPageviewUrl({ ...article, post: { slug: "guide?private" } }),
  ).toBeUndefined();
  expect(
    publicPageviewUrl({
      ...article,
      origin: "https://staging.agoracitizen.network",
    }),
  ).toBeUndefined();
});

it("never counts private or application routes even with stale public data", () => {
  expect(
    publicPageviewUrl({ ...page, routeId: "/email-updates/[action]/[token]" }),
  ).toBeUndefined();
  expect(
    publicPageviewUrl({
      ...page,
      routeId: "/(agora)/project/[projectAddress]",
    }),
  ).toBeUndefined();
  expect(
    publicPageviewUrl({ ...page, routeId: "/(agora)/explore/search" }),
  ).toBeUndefined();
  expect(publicPageviewUrl({ ...page, routeId: null })).toBeUndefined();
});
