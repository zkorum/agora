import { expect, test } from "vitest";

import {
  projectDefaultsMatch,
  type ProjectManagementSettings,
  projectSettingsMatches,
  type SaveProjectDefaultsRequest,
} from "./project-management-settings.js";

const confirmed: ProjectManagementSettings = {
  preModerationEnabled: false,
  projectManagementSlugId: "example",
  editToken: "after",
  projectTitle: "Town square",
  body: "<p>Community project</p>",
  languageSettings: {
    dynamicTranslationEnabled: false,
    targetLanguageCodes: ["es", "fr"],
  },
  participationMode: "guest",
  emailUpdatesEnabled: false,
  surveyRevision: 0,
  surveyQuestionSlugIds: {},
};

test("a lost defaults reply is confirmed by the saved mode and language policy", () => {
  const request: SaveProjectDefaultsRequest = {
    projectManagementSlugId: confirmed.projectManagementSlugId,
    editToken: "before",
    participationMode: "guest",
    languageSettings: {
      dynamicTranslationEnabled: false,
      targetLanguageCodes: ["fr", "es"],
    },
  };
  expect(projectDefaultsMatch({ settings: confirmed, request })).toBe(true);
  expect(
    projectDefaultsMatch({
      settings: { ...confirmed, participationMode: "email_verification" },
      request,
    }),
  ).toBe(false);
  expect(
    projectDefaultsMatch({
      settings: {
        ...confirmed,
        languageSettings: {
          ...confirmed.languageSettings,
          targetLanguageCodes: ["fr"],
        },
      },
      request,
    }),
  ).toBe(false);
});

test("a lost content reply requires both original fields to match", () => {
  const requested = {
    projectManagementSlugId: confirmed.projectManagementSlugId,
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
