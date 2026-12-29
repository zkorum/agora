import { expect, type Page, type Request, test } from "@playwright/test";

import type { PostApiV1OrganizationProfileEditGetResponse } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";

import messages from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const png = {
  name: "local-cover.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=",
    "base64",
  ),
};

async function imageUploadForm(request: Request) {
  const contentType = await request.headerValue("content-type");
  const raw = request.postDataBuffer();
  if (!contentType || !raw) throw new Error("Missing multipart body");
  return await new Response(new Uint8Array(raw), {
    headers: { "content-type": contentType },
  }).formData();
}

function watchStaleAssignmentWarnings(page: Page) {
  const warnings: string[] = [];
  page.on("console", (event) => {
    if (event.text().includes("assignment_value_stale")) {
      warnings.push(event.text());
    }
  });
  return warnings;
}

test.beforeEach(async ({ page }) => {
  await provisionSignedInDevice(page);
});

test("deletion during editing closes both editors and offers a way back without submitting", async ({
  page,
}) => {
  const organizationSlugId = "testOrg";
  const organizationHandle = "town-council";
  let deleted = false;
  let writes = 0;
  let checks = 0;
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({ json: { organizationHandle } }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    deleted
      ? route.fulfill({ status: 404, json: {} })
      : route.fulfill({
          json: {
            organizationHandle,
            defaultLanguageCode: "en",
            original: { displayName: "Town council", description: "" },
            localizations: [],
            revision: "initial",
            uploadsEnabled: false,
          } satisfies PostApiV1OrganizationProfileEditGetResponse,
        }),
  );
  await page.route("**/api/v1/organization/profile/edit/save", (route) => {
    writes++;
    return route.abort();
  });
  await page.route("**/api/v1/organization/memberships/status", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ organizationSlugId });
    checks++;
    return checks === 1
      ? route.fulfill({
          status: 503,
          headers: {
            "Access-Control-Expose-Headers": "Retry-After",
            "Retry-After": "90",
          },
        })
      : route.fulfill({ json: { status: "organization_deleted" } });
  });
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({ json: { organizations: [] } }),
  );
  await page.goto(`/organizations/${organizationSlugId}/profile`);
  const main = page.getByRole("main");
  const name = main.getByRole("textbox", { name: messages.org_name });
  const handle = main.getByRole("textbox", { name: messages.org_handle });
  await name.fill("Private draft");
  await handle.fill("draft-handle");
  expect(checks).toBe(0);
  deleted = true;
  await main.getByRole("button", { name: messages.org_save_profile }).click();
  await expect(name).toHaveCount(0);
  await expect(handle).toHaveCount(0);
  const back = main.getByRole("link", { name: messages.org_mine });
  await expect(back).toHaveAttribute("href", "/organizations");
  await expect(main.getByText(messages.org_unavailable)).toBeVisible();
  await main.getByRole("button", { name: messages.auth_retry }).press("Enter");
  await expect(
    main.getByRole("heading", { name: messages.org_deleted }),
  ).toBeVisible();
  await expect(main.getByText(messages.org_unavailable)).toHaveCount(0);
  await back.press("Enter");
  await expect(page).toHaveURL("/organizations");
  await expect(main.getByText(messages.org_no_memberships)).toBeVisible();
  expect(writes).toBe(0);
  expect(checks).toBe(2);
});

test("the live profile stages images only on Save and checks a lost response without replay", async ({
  context,
  page,
}) => {
  const staleAssignments = watchStaleAssignmentWarnings(page);
  const organizationSlugId = "testOrg";
  const organizationHandle = "town-council";
  const updatedName = "Town Council Assembly";
  const websiteUrl = "https://council.example.org";
  let published: PostApiV1OrganizationProfileEditGetResponse = {
    organizationHandle,
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    revision: "initial",
    uploadsEnabled: true,
  };
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: [
          {
            organizationSlugId,
            name: published.original.displayName,
            role: "admin",
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({ json: { organizationHandle } }),
  );
  let saveRequests = 0;
  let recoveryReads = 0;
  let canRecover = false;
  await page.route("**/api/v1/organization/profile/edit/get", async (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ organizationSlugId });
    if (saveRequests) {
      recoveryReads++;
      if (!canRecover) {
        await route.fulfill({ status: 503, json: {} });
        return;
      }
    }
    await route.fulfill({ json: published });
  });
  let uploadedId: string | undefined;
  let logoId: string | undefined;
  const logo = { ...png, name: "logo.png" };
  const releaseUploads = Promise.withResolvers<undefined>();
  let uploads = 0;
  await page.route(
    "**/api/v1/organization/profile/edit/upload",
    async (route) => {
      uploads++;
      const request = route.request();
      expectBearerToken(request);
      const form = await imageUploadForm(request);
      expect(form.get("organizationSlugId")).toBe(organizationSlugId);
      const id = form.get("assetSlugId");
      if (typeof id !== "string") throw new Error("Missing asset ID");
      expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("Missing image file");
      if (file.name === logo.name) {
        expect(form.get("purpose")).toBe("logo");
        logoId = id;
        await releaseUploads.promise;
        await route.fulfill({ json: { assetSlugId: id } });
        return;
      }
      expect(file.name).toBe(png.name);
      expect(form.get("purpose")).toBe("cover");
      expect(Buffer.from(await file.arrayBuffer())).toEqual(png.buffer);
      uploadedId = id;
      await releaseUploads.promise;
      await route.fulfill({ json: { assetSlugId: id } });
    },
  );
  await page.route(
    "**/api/v1/organization/profile/edit/save",
    async (route) => {
      saveRequests++;
      expectBearerToken(route.request());
      if (!uploadedId || !logoId)
        throw new Error("Save happened before upload");
      const original = { displayName: updatedName, description: "" };
      const localizations = [
        {
          languageCode: "fr",
          displayName: "Assemblée du conseil",
          description: "",
        },
      ] satisfies PostApiV1OrganizationProfileEditGetResponse["localizations"];
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        expectedRevision: "initial",
        websiteUrl,
        original,
        localizations,
        logo: { kind: "replace", assetSlugId: logoId },
        cover: { kind: "replace", assetSlugId: uploadedId },
      });
      published = {
        ...published,
        revision: "saved",
        websiteUrl,
        original,
        localizations,
        logo: { assetSlugId: logoId, url: "https://example.org/logo.png" },
        cover: {
          assetSlugId: uploadedId,
          url: "https://example.org/cover.png",
        },
      };
      await route.abort("connectionreset");
    },
  );

  await page.goto(`/organizations/${organizationSlugId}`);
  await page.getByRole("link", { name: messages.org_profile }).click();
  await expect(
    page.getByRole("region", { name: messages.org_edit_handle }),
  ).toBeVisible();
  const original = page.getByRole("group", {
    name: m.org_profile_original({ language: "English" }),
  });
  const displayName = original.getByRole("textbox", {
    name: messages.org_name,
  });
  await displayName.fill("An unsaved name");
  await page
    .getByRole("banner")
    .getByRole("link", { name: published.original.displayName, exact: true })
    .click();
  const leave = page.getByRole("dialog");
  await leave
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(page).toHaveURL(`/organizations/${organizationSlugId}`);
  expect(saveRequests).toBe(0);
  expect(uploads).toBe(0);
  await page.getByRole("link", { name: messages.org_profile }).click();
  await expect(displayName).toHaveValue(published.original.displayName);
  await original
    .getByRole("textbox", { name: messages.org_name })
    .fill(updatedName);
  const website = page.getByRole("textbox", { name: messages.org_website });
  await website.fill(websiteUrl);
  await page
    .getByRole("combobox", { name: messages.org_profile_add_translation })
    .click();
  await page.getByRole("option", { name: "Français" }).click();
  await page
    .getByRole("group", { name: "Français" })
    .getByRole("textbox", { name: messages.org_name })
    .fill("Assemblée du conseil");
  await page.getByLabel(messages.org_logo, { exact: true }).setInputFiles(logo);
  await expect(page.getByText(logo.name, { exact: true })).toBeVisible();
  await page.getByLabel(messages.org_cover, { exact: true }).setInputFiles(png);
  await expect(page.getByText(png.name)).toBeVisible();
  expect(uploads).toBe(0);
  expect(saveRequests).toBe(0);
  await page.getByRole("button", { name: messages.org_save_profile }).click();
  await expect.poll(() => uploads).toBe(2);
  expect(saveRequests).toBe(0);
  releaseUploads.resolve(undefined);
  await expect(page.getByText(messages.org_write_uncertain)).toBeVisible();
  await expect(
    original.getByRole("textbox", { name: messages.org_name }),
  ).toHaveValue(updatedName);
  await context.setOffline(true);
  canRecover = true;
  await context.setOffline(false);
  await expect(page.getByText(messages.org_profile_saved)).toBeVisible();
  await expect(website).toHaveValue(websiteUrl);
  expect(recoveryReads).toBeGreaterThan(0);
  expect(saveRequests).toBe(1);
  expect(uploads).toBe(2);
  await expect(
    original.getByRole("textbox", { name: messages.org_name }),
  ).toHaveValue(updatedName);
  await expect(
    page.getByRole("button", { name: messages.org_save_profile }),
  ).toBeDisabled();
  expect(staleAssignments).toEqual([]);
});

test("a confirmed handle replaces cached profile links even when refresh fails", async ({
  page,
}) => {
  const organizationSlugId = "testOrg";
  const organizationHandle = "old-town";
  let saved = false;
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    saved
      ? route.fulfill({ status: 503 })
      : route.fulfill({
          json: {
            organizations: [
              {
                organizationSlugId,
                organizationHandle,
                publicProfile: { organizationHandle },
                name: "Town",
                role: "admin",
              },
            ],
          },
        }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    saved
      ? route.fulfill({ status: 503 })
      : route.fulfill({
          json: {
            organizationHandle,
            defaultLanguageCode: "en",
            original: { displayName: "Town", description: "" },
            localizations: [],
            revision: "initial",
            uploadsEnabled: false,
          } satisfies PostApiV1OrganizationProfileEditGetResponse,
        }),
  );
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({
      json: { organizationHandle: saved ? "new-town" : organizationHandle },
    }),
  );
  await page.route("**/api/v1/organization/handle/update", (route) => {
    saved = true;
    return route.fulfill({ json: { organizationHandle: "new-town" } });
  });
  await page.goto(`/organizations/${organizationSlugId}`);
  const link = page.getByRole("link", { name: messages.org_view_public });
  await expect(link).toHaveAttribute("href", "/explore/organizations/old-town");
  await page.getByRole("link", { name: messages.org_profile }).click();
  await expect(link).toHaveAttribute("href", "/explore/organizations/old-town");
  const handle = page.getByRole("textbox", { name: messages.org_handle });
  await handle.fill("new-town");
  await handle.press("Enter");
  await expect(page.getByText(messages.org_handle_saved)).toBeVisible();
  await expect(link).toHaveAttribute("href", "/explore/organizations/new-town");
  await page.goBack();
  await expect(link).toHaveAttribute("href", "/explore/organizations/new-town");
});

test("revoked profile access clears both editors and never revives a draft on reauthorization or cached Forward", async ({
  context,
  page,
}) => {
  const organizationSlugId = "testOrg";
  const published = {
    organizationHandle: "town-council",
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    revision: "initial",
    uploadsEnabled: false,
  } satisfies PostApiV1OrganizationProfileEditGetResponse;
  let admin = true;
  let profileStatus = 200;
  let handleStatus = 200;
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: [
          {
            organizationSlugId,
            name: published.original.displayName,
            role: admin ? "admin" : "manager",
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    route.fulfill({
      status: profileStatus,
      json: profileStatus === 200 ? published : {},
    }),
  );
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({
      status: handleStatus,
      json:
        handleStatus === 200
          ? { organizationHandle: published.organizationHandle }
          : {},
    }),
  );
  let writes = 0;
  await page.route(
    /\/organization\/(?:handle\/update|profile\/edit\/(?:save|upload))$/,
    (route) => {
      writes++;
      return route.fulfill({ status: 403, json: {} });
    },
  );
  await page.goto(`/organizations/${organizationSlugId}`);
  const entry = page.getByRole("link", { name: messages.org_profile });
  await entry.click();
  const name = page.getByRole("textbox", { name: messages.org_name });
  const handle = page.getByRole("textbox", { name: messages.org_handle });
  await expect(name).toHaveValue(published.original.displayName);
  await page.goBack();
  await expect(entry).toBeVisible();
  profileStatus = 503;
  await page.goForward();
  await expect(name).toHaveValue(published.original.displayName);
  const retryProfile = page.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await expect(retryProfile).toBeVisible();
  await name.fill("Reverted edit");
  await name.fill(published.original.displayName);
  published.original.displayName = "Freshly renamed council";
  published.revision = "renamed";
  profileStatus = 200;
  await retryProfile.click();
  await expect(name).toHaveValue(published.original.displayName);
  await name.fill("Private unsent edit");
  await handle.fill("unsent-handle");
  await expect(
    page.getByRole("link", {
      name: `@${published.organizationHandle}`,
    }),
  ).toHaveAttribute(
    "href",
    `/explore/organizations/${published.organizationHandle}`,
  );
  await expect(page.getByText(/\/explore\/organizations\//)).toHaveCount(0);
  await expect(
    page.getByText(messages.org_handle_rename_warning),
  ).toBeVisible();
  const viewPublic = page.getByRole("link", { name: messages.org_view_public });
  await viewPublic.click();
  const keep = page.getByRole("button", { name: messages.editor_keep_editing });
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(viewPublic).toBeFocused();
  await expect(name).toHaveValue("Private unsent edit");
  await expect(handle).toHaveValue("unsent-handle");
  // The separate handle request confirms loss of the same capability, even
  // if the profile endpoint is unreachable and has a cached last success.
  await context.setOffline(true);
  handleStatus = 404;
  profileStatus = 503;
  await page.route("**/api/v1/organization/memberships/status", (route) =>
    route.fulfill({ json: { status: "active", role: "manager" } }),
  );
  await context.setOffline(false);
  await expect(handle).toHaveCount(0);
  await expect(name).toHaveCount(0);
  await expect(page.getByText(messages.org_admin_required)).toBeVisible();
  await context.setOffline(true);
  handleStatus = profileStatus = 200;
  await context.setOffline(false);
  await expect(handle).toHaveValue(published.organizationHandle);
  await expect(name).toHaveValue(published.original.displayName);

  admin = false;
  await page.goBack();
  await expect(
    page.getByText(m.org_your_role({ role: messages.org_manager })),
  ).toBeVisible();
  await expect(entry).toHaveCount(0);
  handleStatus = profileStatus = 503;
  await page.goForward();
  await expect(
    page.getByRole("region", { name: messages.org_edit_handle }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.auth_retry }).first(),
  ).toBeVisible();
  await expect(handle).toHaveCount(0);
  await expect(name).toHaveCount(0);
  expect(writes).toBe(0);
});

test("an expired image stays in the draft and is restaged only on the next Save", async ({
  page,
}) => {
  const organizationSlugId = "testOrg";
  const published: PostApiV1OrganizationProfileEditGetResponse = {
    organizationHandle: "town-council",
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    revision: "initial",
    uploadsEnabled: true,
  };
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({
      json: { organizationHandle: published.organizationHandle },
    }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    route.fulfill({ json: published }),
  );
  const uploadedIds: string[] = [];
  await page.route(
    "**/api/v1/organization/profile/edit/upload",
    async (route) => {
      const form = await imageUploadForm(route.request());
      const assetSlugId = form.get("assetSlugId");
      expect(form.get("purpose")).toBe("cover");
      if (typeof assetSlugId !== "string") throw new Error("Missing asset ID");
      uploadedIds.push(assetSlugId);
      await route.fulfill({ json: { assetSlugId } });
    },
  );
  let saves = 0;
  await page.route(
    "**/api/v1/organization/profile/edit/save",
    async (route) => {
      saves++;
      const assetSlugId = uploadedIds.at(-1);
      if (!assetSlugId) throw new Error("Save happened before upload");
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        expectedRevision: published.revision,
        cover: { kind: "replace", assetSlugId },
      });
      if (saves === 1) {
        await route.fulfill({
          status: 410,
          json: { message: "Image expired" },
        });
      } else {
        await route.fulfill({
          json: {
            ...published,
            revision: "saved",
            cover: { assetSlugId, url: "https://example.invalid/cover.png" },
          },
        });
      }
    },
  );

  await page.goto(`/organizations/${organizationSlugId}/profile`);
  const save = page.getByRole("button", { name: messages.org_save_profile });
  await page.getByLabel(messages.org_cover, { exact: true }).setInputFiles(png);
  await save.click();
  await expect(page.getByRole("alert")).toHaveText(
    messages.authoring_action_failed,
  );
  await expect(page.getByText(png.name)).toBeVisible();
  expect(saves).toBe(1);
  expect(uploadedIds).toHaveLength(1);
  await save.click();
  await expect(page.getByText(messages.org_profile_saved)).toBeVisible();
  expect(saves).toBe(2);
  expect(uploadedIds).toHaveLength(2);
  expect(new Set(uploadedIds).size).toBe(2);
});

test("a profile conflict keeps the draft, shows saved values, and waits for another explicit Save", async ({
  page,
}) => {
  const staleAssignments = watchStaleAssignmentWarnings(page);
  const organizationSlugId = "testOrg";
  const organizationHandle = "town-council";
  const myName = "My draft name";
  const savedDescription = "Another editor’s description";
  const myTranslation = {
    languageCode: "fr",
    displayName: "Mon conseil",
    description: "",
  } satisfies PostApiV1OrganizationProfileEditGetResponse["localizations"][number];
  const savedTranslation = {
    ...myTranslation,
    displayName: "Le conseil",
    description: "Description conservée",
  };
  let published: PostApiV1OrganizationProfileEditGetResponse = {
    organizationHandle,
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    logo: { url: "https://example.invalid/logo.png" },
    revision: "initial",
    uploadsEnabled: false,
  };
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({ json: { organizationHandle } }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    route.fulfill({ json: published }),
  );
  let writes = 0;
  await page.route(
    "**/api/v1/organization/profile/edit/save",
    async (route) => {
      writes++;
      if (writes === 1) {
        expect(route.request().postDataJSON()).toEqual({
          organizationSlugId,
          expectedRevision: "initial",
          original: { displayName: myName, description: "" },
          localizations: [myTranslation],
          logo: { kind: "remove" },
        });
        published = {
          ...published,
          revision: "another-edit",
          localizations: [savedTranslation],
          original: {
            displayName: "Another editor’s name",
            description: savedDescription,
          },
        };
        await route.fulfill({ status: 409, json: { message: "Conflict" } });
        return;
      }
      const original = { displayName: myName, description: savedDescription };
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        expectedRevision: "another-edit",
        original,
        logo: { kind: "remove" },
      });
      await route.fulfill({
        json: {
          ...published,
          original,
          logo: undefined,
          revision: "saved",
        },
      });
    },
  );

  await page.goto(`/organizations/${organizationSlugId}/profile`);
  const original = page.getByRole("group", {
    name: m.org_profile_original({ language: "English" }),
  });
  const name = original.getByRole("textbox", { name: messages.org_name });
  const save = page.getByRole("button", { name: messages.org_save_profile });
  const removal = m.org_profile_reset_image({ label: messages.org_logo });
  await name.fill(myName);
  await page
    .getByRole("combobox", { name: messages.org_profile_add_translation })
    .click();
  await page.getByRole("option", { name: "Français" }).click();
  const translation = page.getByRole("group", {
    name: "Français",
    exact: true,
  });
  await translation
    .getByRole("textbox", { name: messages.org_name })
    .fill(myTranslation.displayName);
  await page
    .getByRole("button", {
      name: m.image_picker_remove_label({ label: messages.org_logo }),
    })
    .click();
  await save.click();

  const review = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  const apply = review.getByRole("button", {
    name: messages.editor_conflict_apply,
  });
  const mine = review.getByRole("radio", {
    name: messages.editor_conflict_mine,
  });
  const saved = review.getByRole("radio", {
    name: messages.editor_conflict_current,
  });
  await expect(review.getByText("Town council")).toBeVisible();
  await expect(review.getByText("Another editor’s name")).toBeVisible();
  await expect(review.getByText(myName)).toBeVisible();
  await expect(review.getByRole("group")).toHaveCount(2);
  await expect(review.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(apply).toBeDisabled();
  await saved.first().check();
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(review).not.toBeVisible();
  await expect(save).toBeFocused();
  await expect(name).toHaveValue(myName);
  await expect(
    translation.getByRole("textbox", { name: messages.org_name }),
  ).toHaveValue(myTranslation.displayName);
  await expect(page.getByRole("button", { name: removal })).toBeEnabled();
  expect(writes).toBe(1);

  await save.click();
  await expect(review).toBeVisible();
  await expect(review.getByRole("radio", { checked: true })).toHaveCount(0);
  await mine.first().check();
  await saved.last().check();
  await apply.click();
  await expect(review).not.toBeVisible();
  await expect(name).toHaveValue(myName);
  await expect(
    translation.getByRole("textbox", { name: messages.org_name }),
  ).toHaveValue(savedTranslation.displayName);
  await expect(
    original.getByRole("textbox", { name: messages.org_description }),
  ).toHaveValue(savedDescription);
  await expect(
    translation.getByRole("textbox", { name: messages.org_description }),
  ).toHaveValue(savedTranslation.description);
  await expect(page.getByRole("button", { name: removal })).toBeEnabled();
  expect(writes).toBe(1);
  await save.click();
  await expect(page.getByText(messages.org_profile_saved)).toBeVisible();
  expect(writes).toBe(2);
  expect(staleAssignments).toEqual([]);
});

test("a profile save keeps unrelated updates, rechecks a race and skips an already satisfied edit", async ({
  page,
}) => {
  const organizationSlugId = "testOrg";
  let published: PostApiV1OrganizationProfileEditGetResponse = {
    organizationHandle: "town-council",
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    revision: "initial",
    uploadsEnabled: false,
  };
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({
      json: { organizationHandle: published.organizationHandle },
    }),
  );
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    route.fulfill({ json: published }),
  );
  let writes = 0;
  await page.route(
    "**/api/v1/organization/profile/edit/save",
    async (route) => {
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        expectedRevision: "updated",
        original: { displayName: "Mine", description: "New description" },
      });
      published = {
        ...published,
        revision: "raced",
        original: { ...published.original, description: "Even newer" },
      };
      await route.fulfill({ status: 409, json: {} });
    },
  );
  await page.goto(`/organizations/${organizationSlugId}/profile`);
  const name = page.getByRole("textbox", { name: messages.org_name });
  const save = page.getByRole("button", { name: messages.org_save_profile });
  await name.fill("Mine");
  published = {
    ...published,
    revision: "updated",
    original: { ...published.original, description: "New description" },
  };
  await save.click();
  await expect(page.getByText(messages.org_profile_not_saved)).toBeVisible();
  await expect(name).toHaveValue("Mine");
  await expect(
    page.getByRole("textbox", { name: messages.org_description }),
  ).toHaveValue("Even newer");
  expect(writes).toBe(1);
  published = {
    ...published,
    revision: "already-saved",
    original: { ...published.original, displayName: "Mine" },
  };
  await save.click();
  await expect(page.getByText(messages.org_profile_saved)).toBeVisible();
  await expect(save).toBeDisabled();
  expect(writes).toBe(1);
});

test("a failed reread after a stale save leaves the draft editable and retries only the read", async ({
  page,
}) => {
  const organizationSlugId = "testOrg";
  const published = {
    organizationHandle: "town-council",
    defaultLanguageCode: "en",
    original: { displayName: "Town council", description: "" },
    localizations: [],
    revision: "initial",
    uploadsEnabled: false,
  } satisfies PostApiV1OrganizationProfileEditGetResponse;
  await page.route("**/api/v1/organization/handle/get", (route) =>
    route.fulfill({
      json: { organizationHandle: published.organizationHandle },
    }),
  );
  let unavailable = false;
  let writes = 0;
  await page.route("**/api/v1/organization/profile/edit/get", (route) =>
    unavailable
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: published }),
  );
  await page.route(
    "**/api/v1/organization/profile/edit/save",
    async (route) => {
      writes++;
      unavailable = true;
      await route.fulfill({ status: 409, json: {} });
    },
  );
  await page.goto(`/organizations/${organizationSlugId}/profile`);
  const name = page.getByRole("textbox", { name: messages.org_name });
  const save = page.getByRole("button", { name: messages.org_save_profile });
  await name.fill("Mine");
  await save.click();
  await expect(page.getByText(messages.org_profile_not_saved)).toBeVisible();
  await expect(name).toHaveValue("Mine");
  await name.fill("Revised");
  unavailable = false;
  published.original.displayName = "Theirs";
  published.revision = "changed";
  const retry = page.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await retry.click();
  await expect(retry).not.toBeVisible();
  await expect(name).toHaveValue("Revised");
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await expect(review.getByText("Theirs")).toBeVisible();
  await review
    .getByRole("button", { name: messages.editor_conflict_cancel })
    .click();
  await expect(name).toHaveValue("Revised");
  expect(writes).toBe(1);
});
