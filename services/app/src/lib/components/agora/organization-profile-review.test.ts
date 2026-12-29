import { expect, it } from "vitest";

import type { OrganizationProfileEdit } from "#lib/api/organization-profile-edit.js";

import {
  type OrganizationImageReplacement,
  reviewOrganizationProfile,
} from "./organization-profile-review.js";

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
  const cover: OrganizationImageReplacement = {
    kind: "replace",
    purpose: "cover",
    file: new File([], "cover.png"),
  };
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
      images: { logo: { kind: "remove" }, cover },
    },
    current,
    stagedAssets: new WeakMap([[cover, "attached"]]),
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

it("keeps the pending edit for retry when one file replaces both images", () => {
  const file = new File([], "shared.png");
  const logo: OrganizationImageReplacement = {
    kind: "replace",
    purpose: "logo",
    file,
  };
  const cover: OrganizationImageReplacement = {
    kind: "replace",
    purpose: "cover",
    file,
  };
  const review = reviewOrganizationProfile({
    draft: {
      base,
      original: base.original,
      localizations: base.localizations,
      images: { logo, cover },
    },
    current: {
      ...base,
      logo: { url: "https://example.org/logo", assetSlugId: "logo-id" },
      revision: "changed",
    },
    stagedAssets: new WeakMap([
      [logo, "logo-id"],
      [cover, "cover-id"],
    ]),
  });
  if (review.kind !== "ready") throw new Error("Unexpected conflict");
  expect(review.draft.images.logo).toBeUndefined();
  expect(review.draft.images.cover).toBe(cover);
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
  const stagedAssets = new WeakMap<OrganizationImageReplacement, string>();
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
