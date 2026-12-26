import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
  mockManagedProject,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

for (const outcome of ["published", "unavailable"] as const) {
  test(`a dismissed publication check that returns ${outcome} respects current access without replay`, async ({
    page,
  }) => {
    await provisionSignedInDevice(page);
    const draftSlugId = "qB-lWum";
    const projectSlugId = "mEiwYH9";
    await mockManagedProject({ page, projectSlugId });
    const organizationSlugId = "5hk2ZroB9RbCGEW09023SA";
    const conversationSlugId = "mapSaved";
    const conversationTitle = "Where should we plant trees?";
    const draftUrl = `/manage/draft/${draftSlugId}`;
    const checkStarted = Promise.withResolvers<undefined>();
    const finishCheck = Promise.withResolvers<undefined>();
    let submissions = 0;
    let checks = 0;
    const activity = {
      title: conversationTitle,
      conversationType: "polis",
      status: "draft",
    };
    await page.route("**/project/management/navigation", (route) =>
      route.fulfill({
        json: {
          title: "Town planning",
          access: "managing",
          conversations: [{ ...activity, draftSlugId }],
        },
      }),
    );
    await page.route("**/conversation/draft/linked/sources", (route) =>
      route.fulfill({
        json: { sources: [{ ...activity, slugId: draftSlugId }] },
      }),
    );
    const sourceId = "garden01";
    const sourceVersion = crypto.randomUUID();
    await page.route("**/conversation/draft/linked/review", (route) =>
      route.fulfill({
        json: {
          draftSlugId,
          revision: 4,
          review: {
            kind: "selected",
            sourceTitle: "Garden ideas",
            canCloseSource: true,
            needsRefresh: false,
            selection: {
              sourceType: "gathering",
              sourceConversationSlugId: sourceId,
              closeSourceOnPublish: false,
              selectedResponses: [{ responseSlugId: "idea001", sourceVersion }],
            },
          },
        },
      }),
    );
    await page.route("**/draft/mapping/resolve", async (route) => {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toEqual({ draftSlugId });
      if (!submissions) {
        await route.fulfill({
          json: {
            kind: "draft",
            projectParticipationMode: "guest",
            defaults: {
              preModerationEnabled: false,
              directoryVisibility: "listed",
              emailUpdatesEnabled: false,
              canConfigureEmailUpdates: true,
              hasContactEmail: false,
            },
            settings: {
              participation: {
                participationModeSettingsSource: "project_inherited",
              },
              surveyConfig: null,
              isIndexed: true,
              conversationEmailUpdateEnabledOverride: null,
            },
            draft: {
              draftSlugId,
              projectSlugId,
              revision: 4,
              conversationTitle,
              votingPresentation: "list",
              allowParticipantStatements: false,
              aiLabelingEnabled: true,
              preferredOpinionGroupCount: null,
              communityResultsVisibility: "everyone",
              seedOpinions: [
                {
                  draftSeedSlugId: "tR4eeOTjts8T-Yin-MockQ",
                  content: "<p>More shade</p>",
                },
              ],
            },
            publicationOwners: [
              {
                organizationSlugId: "tR4eeOTjts8T-Yin-MockQ",
                name: "Parks group",
              },
              { organizationSlugId, name: "Town council" },
            ],
          },
        });
        return;
      }
      if (++checks === 1) {
        checkStarted.resolve(undefined);
        await finishCheck.promise;
      }
      await route.fulfill({
        json:
          outcome === "published"
            ? { kind: outcome, conversationSlugId }
            : { kind: outcome },
      });
    });
    await page.route("**/draft/mapping/publish", async (route) => {
      submissions++;
      expect(route.request().postDataJSON()).toEqual({
        draftSlugId,
        organizationSlugId,
        expectedRevision: 4,
        ...(outcome === "published" && {
          closeSourceConversationSlugId: sourceId,
        }),
      });
      await route.abort("connectionreset");
    });
    await page.route("**/conversation/management/resolve", (route) =>
      route.fulfill({ json: { method: "polis", projectSlugId } }),
    );
    await page.route("**/conversation/management/mapping/setup", (route) =>
      route.fulfill({
        json: {
          projectSlugId,
          conversationTitle,
          isClosed: false,
          sourceVersion: "e6a558a1-656f-4352-bcff-7d37e9d68002",
          votingPresentation: "list",
          participantStatements: { supported: true, enabled: true },
          preferredOpinionGroupCount: null,
          aiLabelingEnabled: false,
          canRequestSeedSuggestions: false,
          seedOpinions: [
            {
              slugId: "seedTree",
              content: "<p>More shade</p>",
              sourceVersion: "0f600a5d-e8f1-45d3-bc55-66847133801f",
              editing: { allowed: true },
            },
          ],
          titleEditing: "allowed",
        },
      }),
    );
    await page.goto(draftUrl);
    const main = page.getByRole("main");
    const header = page.getByRole("banner");
    const dialog = page.getByRole("dialog", {
      name: messages.project_workspace_publish_tab,
    });
    await header
      .getByRole("button", { name: messages.project_workspace_publish_tab })
      .click();
    const publish = dialog.getByRole("button", {
      name: messages.project_workspace_publish_tab,
    });
    await expect(publish).toBeDisabled();
    const closeSource = dialog.getByRole("switch", {
      name: messages.linked_create_close_source.replace(
        "{title}",
        "Garden ideas",
      ),
    });
    await expect(closeSource).toBeChecked();
    if (outcome === "unavailable") await closeSource.click();
    await dialog
      .getByRole("combobox", { name: messages.mapping_publish_owner })
      .click();
    await page.getByRole("option", { name: "Town council" }).click();
    await publish.press("Enter");
    await checkStarted.promise;
    await expect(
      dialog.getByText(messages.mapping_publish_checking),
    ).toBeVisible();
    const checking = dialog.getByRole("button", {
      name: messages.mapping_publish_check_pending,
    });
    await expect(checking).toHaveAttribute("aria-busy", "true");
    await expect(checking).toBeDisabled();
    await expect(checking).toBeFocused();
    await checking.press("Enter");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const checked = page.waitForResponse((response) =>
      response.url().endsWith("/mapping/resolve"),
    );
    finishCheck.resolve(undefined);
    await checked;
    const check = header.getByRole("button", {
      name: messages.project_create_check_again,
    });
    if (outcome === "unavailable") {
      await expect(
        main.getByRole("heading", {
          name: messages.management_unavailable_title,
        }),
      ).toBeVisible();
      await expect(main.getByText(conversationTitle)).toHaveCount(0);
      await expect(check).toHaveCount(0);
      await expect(page).toHaveURL(draftUrl);
      expect(submissions).toBe(1);
      expect(checks).toBe(1);
      return;
    }
    await expect(check).toBeFocused();
    await expect(page).toHaveURL(draftUrl);
    await check.click();
    await expect(page).toHaveURL(`/manage/activity/${conversationSlugId}`);
    await expect(main.getByText("More shade", { exact: true })).toBeVisible();
    expect(submissions).toBe(1);
    expect(checks).toBe(2);
  });
}
