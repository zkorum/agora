import { expect, it } from "vitest";

import type { ProjectManagementSettings } from "#lib/api/project-management-settings.js";
import { projectSurveyEditImpact } from "$logic/agora/project-survey.js";

import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
import {
  createProjectSettingsDraft,
  reviewProjectDefaults,
  reviewProjectSettings,
} from "./project-settings-review.js";

const opening: ProjectManagementSettings = {
  projectSlugId: "qB-lWum",
  projectTitle: "Garden",
  body: "",
  editToken: "0".repeat(64),
  contact: { email: "garden@example.org", firstName: "Ada" },
  languageSettings: {
    dynamicTranslationEnabled: false,
    targetLanguageCodes: ["de", "fr"],
  },
  preModerationEnabled: false,
  participationMode: "guest",
  emailUpdatesEnabled: false,
  canConfigureEmailUpdates: true,
  contactRemovalBlocked: false,
  surveyRevision: 0,
  surveyQuestionSlugIds: {},
};

it("keeps current email defaults unless the draft explicitly changed them", () => {
  const current: ProjectManagementSettings = {
    ...opening,
    participationMode: "email_verification",
    emailUpdatesEnabled: true,
  };
  const draft = createProjectSettingsDraft(opening);
  draft.defaults.preModerationEnabled = true;
  expect(reviewProjectSettings({ draft, current })).toMatchObject({
    kind: "ready",
    draft: {
      defaults: { emailUpdatesEnabled: true, preModerationEnabled: true },
    },
  });
  const disabling = createProjectSettingsDraft(current);
  disabling.defaults.emailUpdatesEnabled = false;
  disabling.defaults.participationMode = "guest";
  expect(reviewProjectSettings({ draft: disabling, current })).toMatchObject({
    kind: "ready",
    draft: {
      defaults: { emailUpdatesEnabled: false, participationMode: "guest" },
    },
  });
});

it("keeps updated contact fields but asks before removing a changed contact", () => {
  const draft = createProjectSettingsDraft(opening);
  draft.contact.firstName = "Jo";
  const current = {
    ...opening,
    contact: { ...opening.contact, roleLabel: "Chair" },
  };
  expect(reviewProjectSettings({ draft, current })).toMatchObject({
    kind: "ready",
    draft: { contact: { firstName: "Jo", roleLabel: "Chair" } },
  });
  draft.contact.email = "";
  draft.contact.firstName = "";
  expect(reviewProjectSettings({ draft, current })).toMatchObject({
    kind: "conflict",
    conflicts: [{ key: "contact", mine: "" }],
  });
});

it("compares translation mode and targets together, ignoring target order", () => {
  const draft = {
    ...opening,
    opening,
    languageSettings: {
      ...opening.languageSettings,
      dynamicTranslationEnabled: true,
    },
  };
  const current: ProjectManagementSettings = {
    ...opening,
    languageSettings: {
      dynamicTranslationEnabled: false,
      targetLanguageCodes: ["fr", "de"],
    },
  };
  expect(reviewProjectDefaults({ draft, current })).toMatchObject({
    kind: "ready",
    draft: { languageSettings: draft.languageSettings },
  });
  current.languageSettings.targetLanguageCodes = ["fr"];
  expect(reviewProjectDefaults({ draft, current })).toMatchObject({
    kind: "conflict",
    conflicts: [{ key: "languageSettings" }],
  });
});

function question(prompt: string): ProjectSurveyQuestion {
  return {
    id: crypto.randomUUID(),
    prompt,
    multiple: false,
    minSelections: 1,
    required: false,
    isPublicAggregateSuppressionEnabled: false,
    options: ["Yes", "No"].map((label) => ({ id: crypto.randomUUID(), label })),
  };
}

it("rebases survey questions by identity without undoing reorder, additions or unrelated edits", () => {
  const one = question("Plant trees?");
  const two = question("Add a bench?");
  const added = question("Add lighting?");
  const draft = createProjectSettingsDraft({
    ...opening,
    survey: { questions: [one, two] },
  });
  const mine = { ...one, prompt: "Plant oaks?" };
  const theirs = { ...two, required: true };
  draft.survey = { questions: [mine, two] };
  const current = { ...opening, survey: { questions: [theirs, added, one] } };
  expect(reviewProjectSettings({ draft, current })).toMatchObject({
    kind: "ready",
    draft: { survey: { questions: [theirs, added, mine] } },
  });
});

it("does not restore a retired question, weaken saved privacy or drop invalidation intent", () => {
  const one = question("Plant trees?");
  const draft = createProjectSettingsDraft({
    ...opening,
    survey: { questions: [one] },
  });
  draft.survey = {
    questions: [{ ...one, prompt: "Plant oaks?", textChangeIsSemantic: true }],
  };
  for (const survey of [
    undefined,
    { questions: [{ ...one, isPublicAggregateSuppressionEnabled: true }] },
    { questions: [{ ...one, prompt: "Plant oaks?" }] },
  ]) {
    const current = { ...opening, survey };
    const review = reviewProjectSettings({ draft, current });
    expect(review.kind).toBe("conflict");
    if (review.kind !== "conflict") throw new Error("Missing conflict");
    const [{ key, mineUnavailable }] = review.conflicts;
    expect(mineUnavailable).toBeTruthy();
    expect(
      reviewProjectSettings({
        draft,
        current,
        choices: new Map([[key, "mine"]]),
      }).kind,
    ).toBe("conflict");
    expect(
      reviewProjectSettings({
        draft,
        current,
        choices: new Map([[key, "current"]]),
      }),
    ).toMatchObject({
      kind: "ready",
      draft: { survey },
    });
  }
});

it("preserves explicit answer invalidation against a newer wording version", () => {
  const one = question("Plant trees?");
  const draft = createProjectSettingsDraft({
    ...opening,
    survey: { questions: [one] },
  });
  draft.survey = {
    questions: [{ ...one, prompt: "Plant oaks?", textChangeIsSemantic: true }],
  };
  const current = {
    ...opening,
    survey: {
      questions: [
        {
          ...one,
          prompt: "Plant maples?",
          semanticVersion: 2,
        },
      ],
    },
  };
  const conflict = reviewProjectSettings({ draft, current });
  if (conflict.kind !== "conflict") throw new Error("Missing conflict");
  const review = reviewProjectSettings({
    draft,
    current,
    choices: new Map([[conflict.conflicts[0].key, "mine"]]),
  });
  if (review.kind !== "ready") throw new Error("Missing resolution");
  expect(review.draft.survey?.questions[0]).toMatchObject({
    prompt: "Plant oaks?",
    textChangeIsSemantic: true,
    semanticVersion: 3,
  });
  expect(
    projectSurveyEditImpact({
      previous: current.survey,
      next: review.draft.survey,
    }),
  ).toEqual({ required: [], optional: ["Plant oaks?"], removed: [] });
});
