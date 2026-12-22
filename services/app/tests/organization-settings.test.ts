import { expect, test } from "@playwright/test";

import type {
  PostApiV1OrganizationDeletionReviewResponse,
  PostApiV1OrganizationMembershipsListResponse,
} from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";

import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

test("localized Organization Settings recovers one deletion after reload without another confirmation", async ({
  page,
}) => {
  const organizationSlugId = "settingsFixture000001A";
  const name = "River Access Association";
  const list = `/fr/organizations/${organizationSlugId}`;
  const path = `${list}/settings`;
  const deletion = "**/api/v1/organization/deletion";
  const reviewProof = `1735689600000.${"1".repeat(64)}.${"2".repeat(64)}`;
  const confirmations: unknown[] = [];
  const outcomes: unknown[] = [];
  let recover = false;
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: confirmations.length
          ? []
          : [{ organizationSlugId, name, role: "admin" }],
      } satisfies PostApiV1OrganizationMembershipsListResponse,
    }),
  );
  await page.route(`${deletion}/review`, (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ organizationSlugId });
    return route.fulfill({
      json: {
        kind: "ready",
        name,
        reviewProof,
      } satisfies PostApiV1OrganizationDeletionReviewResponse,
    });
  });
  await page.route(`${deletion}/confirm`, (route) => {
    expectBearerToken(route.request());
    confirmations.push(route.request().postDataJSON());
    return route.abort("connectionreset");
  });
  await page.route(`${deletion}/outcome`, (route) => {
    expectBearerToken(route.request());
    outcomes.push(route.request().postDataJSON());
    return recover
      ? route.fulfill({ json: { kind: "deleted" } })
      : route.fulfill({ status: 503, headers: { "Retry-After": "90" } });
  });

  await page.goto(list);
  await page.getByRole("link", { name: fr.org_settings, exact: true }).click();
  await expect(page).toHaveURL(path);
  const opener = page.getByRole("main").getByRole("button", {
    name: fr.org_delete_action,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: m.org_delete_title({ name }, { locale: "fr" }),
  });
  await opener.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(confirmations).toEqual([]);
  await opener.press("Enter");
  await dialog.getByRole("button", { name: fr.org_delete_action }).click();
  await expect(page.getByText(fr.workspace_delete_unconfirmed)).toBeVisible();
  expect(confirmations).toEqual([{ organizationSlugId, reviewProof }]);
  expect(outcomes.length).toBeGreaterThan(0);
  const readsBeforeReload = outcomes.length;

  page.on("request", (request) => {
    if (
      request.isNavigationRequest() &&
      new URL(request.url()).pathname === path
    )
      recover = true;
  });
  await page.reload();
  await expect(page).toHaveURL("/fr/organizations");
  await expect(page.getByText(fr.org_deleted, { exact: true })).toBeVisible();
  expect(confirmations).toHaveLength(1);
  expect(outcomes.length).toBeGreaterThan(readsBeforeReload);
  for (const outcome of outcomes)
    expect(outcome).toEqual({ organizationSlugId, reviewProof });
  await page.route("**/api/v1/organization/memberships/status", (route) =>
    route.fulfill({ json: { status: "organization_deleted" } }),
  );
  await page.goto(path);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: fr.org_deleted }),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: fr.org_mine })).toHaveAttribute(
    "href",
    "/fr/organizations",
  );
  await expect(opener).toHaveCount(0);
});
