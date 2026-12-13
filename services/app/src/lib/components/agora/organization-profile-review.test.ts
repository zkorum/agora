import { expect, it } from "vitest";

import type { OrganizationProfileEdit } from "#lib/api/organization-profile-edit.js";

import { reviewOrganizationProfile } from "./organization-profile-review.js";

const base: OrganizationProfileEdit = {
  organizationHandle: "town-council",
  defaultLanguageCode: "en",
  original: { displayName: "Council", description: "" },
  localizations: [
    { languageCode: "fr", displayName: "Conseil", description: "" },
  ],
  logo: { url: "https://example.org/old" },
  revision: "initial",
  uploadsEnabled: true,
};

it("recognizes an already attached image by ID but asks before removing a changed logo", () => {
  const file = new File([], "cover.png");
  const current = {
    ...base,
    logo: { url: "https://example.org/new" },
    cover: { url: "https://example.org/cover", assetSlugId: "attached" },
    revision: "changed",
  };
  const review = reviewOrganizationProfile({
    draft: {
      base,
      original: base.original,
      localizations: base.localizations,
      images: { logo: { kind: "remove" }, cover: { kind: "replace", file } },
    },
    current,
    stagedAssets: new WeakMap([[file, "attached"]]),
  });
  expect(review).toMatchObject({
    kind: "conflict",
    conflicts: [
      {
        key: "logo",
        original: base.logo,
        current: current.logo,
        mine: undefined,
      },
    ],
  });
});

it("never silently recreates a deleted translation or retargets the original language", () => {
  const draft = {
    base,
    original: base.original,
    localizations: base.localizations.map((item) => ({
      ...item,
      description: "Ma ville",
    })),
    images: {},
  };
  const current = { ...base, localizations: [], revision: "changed" };
  const stagedAssets = new WeakMap<File, string>();
  expect(
    reviewOrganizationProfile({ draft, current, stagedAssets }),
  ).toMatchObject({
    kind: "conflict",
    conflicts: [{ key: "fr:translation" }],
  });
  expect(
    reviewOrganizationProfile({
      draft,
      current,
      stagedAssets,
      choices: new Map([["fr:translation", "current"]]),
    }),
  ).toMatchObject({ kind: "ready", draft: { localizations: [] } });
  expect(
    reviewOrganizationProfile({
      draft,
      current: { ...current, defaultLanguageCode: "fr" },
      stagedAssets,
    }).kind,
  ).toBe("language-changed");
});
