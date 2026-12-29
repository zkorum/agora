import { expect, test } from "@playwright/test";
import { z } from "zod";

import type { PostApiV1OrganizationMembershipsListResponse } from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  mockEmptyProjectList,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const memberships = "**/api/v1/organization/memberships/list";
const ownership = "**/api/v1/project/management/ownership/incoming";
const received = "**/api/v1/organization/invitations/received";

test.beforeEach(async ({ page }) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  await page.route(received, (route) =>
    route.fulfill({ json: { invitations: [] } }),
  );
});

test("creation suggests a handle, preserves edits and opens the profile only after claiming it", async ({
  page,
}) => {
  const writes: unknown[] = [];
  await page.route(memberships, (route) =>
    route.fulfill({ json: { organizations: [] } }),
  );
  await page.route(ownership, (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/organization/handle/suggest", (route) => {
    expectBearerToken(route.request());
    const { organizationHandle } = z
      .object({ organizationHandle: z.string() })
      .parse(route.request().postDataJSON());
    return route.fulfill({
      json: {
        organizationHandle:
          organizationHandle === "cafe-central"
            ? "cafe-central-2"
            : organizationHandle === "corner" && writes.length
              ? "corner-2"
              : organizationHandle,
      },
    });
  });
  await page.route("**/api/v1/organization/management/create", (route) => {
    const body = z
      .object({
        organizationSlugId: z.string(),
        organizationHandle: z.string(),
        displayName: z.string(),
        defaultLanguageCode: z.string(),
      })
      .parse(route.request().postDataJSON());
    writes.push(body);
    return writes.length === 1
      ? route.fulfill({ status: 422, json: {} })
      : route.fulfill({
          json: {
            organizationSlugId: body.organizationSlugId,
            organizationHandle: body.organizationHandle,
          },
        });
  });
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({ json: { organizationHandle: "corner-2" } }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    route.fulfill({
      json: {
        organizationHandle: "corner-2",
        defaultLanguageCode: "fr",
        original: { displayName: "Corner Café", description: "" },
        localizations: [],
        revision: "initial",
        uploadsEnabled: true,
      },
    }),
  );
  await page.goto("/fr/organizations");
  await page.getByRole("button", { name: fr.org_create }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: fr.org_create_language }),
  ).toHaveValue("Français");
  const name = dialog.getByRole("textbox", { name: fr.org_name });
  const handle = dialog.getByRole("textbox", { name: fr.org_handle });
  const create = dialog.getByRole("button", { name: fr.org_create });
  await name.fill("Café Central");
  await expect(handle).toHaveValue("cafe-central-2");
  await expect(
    dialog.getByText(/\/explore\/organizations\/cafe-central-2$/),
  ).toBeVisible();
  await handle.fill("corner");
  await name.fill("Corner Café");
  await expect(handle).toHaveValue("corner");
  await create.click();
  await expect(dialog.getByText(fr.org_handle_taken)).toBeVisible();
  await expect(create).toBeDisabled();
  await dialog.getByRole("button", { name: /@corner-2/ }).click();
  await create.click();
  await expect(page).toHaveURL(/\/organizations\/[\w-]{7}\/profile$/);
  expect(writes).toEqual([
    expect.objectContaining({
      displayName: "Corner Café",
      organizationHandle: "corner",
    }),
    expect.objectContaining({
      displayName: "Corner Café",
      organizationHandle: "corner-2",
      defaultLanguageCode: "fr",
    }),
  ]);
  await expect(page.getByRole("textbox", { name: fr.org_handle })).toHaveValue(
    "corner-2",
  );
  await expect(page.getByRole("textbox", { name: fr.org_name })).toHaveValue(
    "Corner Café",
  );
});

test("filtered memberships keep the saved default, batch, focus and scroll on Back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  const owner = {
    name: "Town hall",
    organizationSlugId: "testOrg",
  };
  const { organizations }: PostApiV1OrganizationMembershipsListResponse = {
    organizations: [
      {
        ...owner,
        role: "admin",
        organizationHandle: "river_council",
        description: "Council meetings",
        publicProfile: { organizationHandle: "river_council" },
      },
      ...Array.from({ length: 26 }, (_, i) => ({
        name: `Town group ${String(i + 1)}`,
        organizationSlugId: String(i).padStart(7, "a"),
        organizationHandle: `town-${String(i)}`,
        role: "manager" as const,
      })),
    ],
  };
  await page.route(memberships, (route) => {
    expectBearerToken(route.request());
    return route.fulfill({ json: { organizations } });
  });
  await page.route(ownership, (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/project/management/create-options", (route) =>
    route.fulfill({
      json: {
        organizations: [{ ...owner, canManageOwners: true }],
        defaultOwnerOrganizationSlugId: owner.organizationSlugId,
      },
    }),
  );
  await page.goto("/organizations");
  const main = page.getByRole("main");
  const mine = main.getByRole("tab", { name: messages.org_mine });
  const search = main.getByRole("searchbox");
  const links = main.getByRole("link", { name: /^Open Town/u });
  const badge = main.getByText(messages.org_default, { exact: true });
  await expect(mine).toContainText("27");
  await expect(links).toHaveCount(24);
  await expect(badge).toBeVisible();
  await search.fill("@RIVER_");
  await expect(links).toHaveCount(1);
  await expect(main.getByText("@river_council")).toBeVisible();
  await expect(main.getByText("Council meetings")).toBeVisible();
  await links.press("Enter");
  await expect(
    main.getByRole("link", { name: messages.org_view_public }),
  ).toHaveAttribute("href", "/explore/organizations/river_council");
  await page.goBack();
  await expect(search).toHaveValue("@RIVER_");
  await search.fill("TOWN");
  await main.getByRole("button", { name: messages.collection_filters }).click();
  await page.getByRole("radio", { name: messages.org_manager }).click();
  await page.keyboard.press("Escape");
  await expect(badge).toHaveCount(0);
  await mine.press("ArrowRight");
  await expect(page).toHaveURL("/organizations?tab=invitations");
  await expect(
    main.getByText(messages.project_ownership_no_pending),
  ).toBeVisible();
  await main
    .getByRole("tab", { name: messages.org_invitations_tab })
    .press("ArrowLeft");
  await expect(mine).toBeFocused();
  await expect(search).toHaveValue("TOWN");
  await main.getByRole("radio", { name: messages.collection_list }).click();
  await main
    .getByRole("button", { name: messages.explore_load_more })
    .press("Enter");
  const firstNew = main.getByRole("link", { name: "Open Town group 25" });
  await expect(firstNew).toBeFocused();
  await expect(links).toHaveCount(26);
  const top = await main.evaluate((element) => element.scrollTop);
  expect(top).toBeGreaterThan(0);
  await firstNew.press("Enter");
  await expect(
    main.getByRole("heading", { name: "Town group 25" }),
  ).toBeVisible();
  await expect(main.getByText("@town-24")).toBeVisible();
  await expect(
    main.getByRole("link", { name: messages.org_view_public }),
  ).toHaveCount(0);
  await page.goBack();
  await expect(firstNew).toBeFocused();
  await expect(search).toHaveValue("TOWN");
  await expect(links).toHaveCount(26);
  await expect
    .poll(() => main.evaluate((element) => element.scrollTop))
    .toBe(top);
  await search.fill("Missing");
  await expect(main.getByText(messages.history_no_matches)).toBeVisible();
  await main
    .getByRole("button", { name: messages.history_clear })
    .press("Enter");
  await expect(search).toBeFocused();
  await expect(links).toHaveCount(24);
  await expect(badge).toBeVisible();
});

test("a failed membership read is not an empty list and does not hide invitations", async ({
  page,
}) => {
  let attempts = 0;
  await page.route(memberships, (route) => {
    attempts++;
    return attempts <= 2
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { organizations: [] } });
  });
  await page.route(ownership, (route) => route.fulfill({ json: [] }));
  await page.goto("/organizations");
  const main = page.getByRole("main");
  const mine = main.getByRole("tab", { name: messages.org_mine });
  await expect(
    main.getByText(messages.project_create_options_error),
  ).toBeVisible();
  await expect(mine).not.toContainText("0");
  await expect(main.getByText(messages.org_no_memberships)).toHaveCount(0);
  await expect(
    main.getByRole("tab", { name: messages.org_invitations_tab }),
  ).toContainText("0");
  await main.getByRole("button", { name: messages.auth_retry }).click();
  await expect(main.getByText(messages.org_no_memberships)).toBeVisible();
  await expect(mine).toContainText("0");
});

test("recipient and co-ownership invitations are counted separately from memberships and require review", async ({
  page,
}) => {
  const invitation = {
    invitationSlugId: "inviteFixture00000001A",
    organizationName: "Association du fleuve",
    role: "manager",
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const { invitationSlugId } = invitation;
  const list = "/fr/organizations?tab=invitations";
  const review = `/fr/invitations/${invitationSlugId}`;
  const decisions: unknown[] = [];
  let outage = true;
  await page.route(memberships, (route) => {
    expect(route.request().headers()["accept-language"]).toBe("fr");
    return route.fulfill({ json: { organizations: [] } });
  });
  await page.route(received, (route) => {
    expectBearerToken(route.request());
    expect(route.request().headers()["accept-language"]).toBe("fr");
    return outage
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: { invitations: decisions.length ? [] : [invitation] },
        });
  });
  await page.route(ownership, (route) =>
    route.fulfill({
      json: [
        {
          invitationSlugId: "ownerInviteFixture000A",
          projectTitle: "River Access",
          sender: {
            organizationSlugId: "senderA",
            name: "Council",
          },
          recipient: {
            organizationSlugId: "targetA",
            name: "City",
          },
          createdAt: invitation.createdAt,
          expiresAt: invitation.expiresAt,
        },
      ],
    }),
  );
  await page.route("**/api/v1/organization/invitations/review", (route) => {
    expectBearerToken(route.request());
    expect(route.request().headers()["accept-language"]).toBe("fr");
    return route.fulfill({
      json: {
        status: "pending",
        invitationSlugId,
        organizationName: invitation.organizationName,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
        email: "river@example.org",
      },
    });
  });
  await page.route("**/api/v1/organization/invitations/respond", (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: "declined" } });
  });
  await page.goto(list);
  const main = page.getByRole("main");
  const tab = main.getByRole("tab", { name: fr.org_invitations_tab });
  await expect(main.getByText(fr.org_invitations_for_you)).toBeVisible();
  await expect(
    main.getByText(fr.org_invitations_for_organizations),
  ).toBeVisible();
  await expect(
    main.getByRole("link", { name: fr.project_ownership_review }),
  ).toBeVisible();
  await expect(main.getByText(fr.authoring_action_failed)).toBeVisible();
  await expect(tab).not.toContainText("1");
  outage = false;
  await main.getByRole("button", { name: fr.auth_retry }).click();
  await expect(tab).toContainText("2");
  await expect(main.getByText("river@example.org")).toHaveCount(0);
  const open = main.getByRole("link", { name: fr.org_review, exact: true });
  await expect(open).toHaveAttribute("href", review);
  await open.press("Enter");
  await expect(page).toHaveURL(review);
  await expect(main.getByText("river@example.org")).toBeVisible();
  expect(decisions).toEqual([]);
  await page.goBack();
  await expect(open).toBeFocused();
  await page.goto(review);
  const back = page
    .getByRole("banner")
    .getByRole("link", { name: fr.org_invitations_tab });
  await expect(back).toHaveAttribute("href", list);
  await main.getByRole("button", { name: fr.org_decline }).click();
  await expect(main.getByText(fr.org_declined)).toBeFocused();
  await back.click();
  await expect(page).toHaveURL(list);
  await expect(tab).toContainText("1");
  await expect(main.getByText(fr.org_no_pending)).toBeVisible();
  expect(decisions).toEqual([{ decision: "decline", invitationSlugId }]);
});
