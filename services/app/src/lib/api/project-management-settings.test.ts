import { expect, test } from "vitest";

import {
  type ProjectManagementSettings,
  projectSettingsMatches,
  type SaveProjectManagementSettingsRequest,
} from "./project-management-settings.js";

const confirmed: ProjectManagementSettings = {
  preModerationEnabled: false,
  projectSlugId: "example",
  editToken: "after",
  projectTitle: "Town square",
  body: "<p>Community project</p>",
  languageSettings: {
    dynamicTranslationEnabled: false,
    targetLanguageCodes: ["es", "fr"],
  },
  participationMode: "guest",
  emailUpdatesEnabled: false,
  canConfigureEmailUpdates: true,
  contactRemovalBlocked: false,
  surveyRevision: 0,
  surveyQuestionSlugIds: {},
};

test("a lost save must confirm an explicit email change but not an untouched default", () => {
  const settings: ProjectManagementSettings = {
    ...confirmed,
    participationMode: "email_verification",
    contact: { email: "garden@example.org" },
    emailUpdatesEnabled: true,
  };
  const defaults = {
    participationMode: settings.participationMode,
    languageSettings: settings.languageSettings,
  };
  const requested = {
    projectSlugId: settings.projectSlugId,
    editToken: "before",
    defaults,
  };
  expect(projectSettingsMatches({ confirmed: settings, requested })).toBe(true);
  expect(
    projectSettingsMatches({
      confirmed: settings,
      requested: {
        ...requested,
        defaults: { ...defaults, emailUpdatesEnabled: false },
      },
    }),
  ).toBe(false);
});

test("a lost project save requires the requested defaults as well as the content", () => {
  const requested: SaveProjectManagementSettingsRequest = {
    projectSlugId: confirmed.projectSlugId,
    editToken: "before",
    content: { projectTitle: confirmed.projectTitle, body: confirmed.body },
    defaults: {
      preModerationEnabled: false,
      participationMode: "guest",
      languageSettings: {
        dynamicTranslationEnabled: false,
        targetLanguageCodes: ["fr", "es"],
      },
    },
  };
  expect(projectSettingsMatches({ confirmed, requested })).toBe(true);
  expect(
    projectSettingsMatches({
      confirmed: { ...confirmed, preModerationEnabled: true },
      requested,
    }),
  ).toBe(false);
  expect(
    projectSettingsMatches({
      confirmed: { ...confirmed, participationMode: "email_verification" },
      requested,
    }),
  ).toBe(false);
  expect(
    projectSettingsMatches({
      confirmed: {
        ...confirmed,
        languageSettings: {
          ...confirmed.languageSettings,
          targetLanguageCodes: ["fr"],
        },
      },
      requested,
    }),
  ).toBe(false);
});

test("a lost content reply requires both original fields to match", () => {
  const requested = {
    projectSlugId: confirmed.projectSlugId,
    editToken: "before",
    content: {
      projectTitle: " Town square ",
      body: "<p>Community project</p>",
    },
  };
  expect(projectSettingsMatches({ confirmed, requested })).toBe(true);
  expect(
    projectSettingsMatches({
      confirmed: { ...confirmed, body: "<p>Later revision</p>" },
      requested,
    }),
  ).toBe(false);
});
