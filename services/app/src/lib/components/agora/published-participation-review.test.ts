import { expect, test } from "vitest";

import type { ParticipationSettings } from "#lib/api/published-mapping-setup.js";
import * as m from "#lib/paraglide/messages.js";

import { reviewParticipation } from "./published-participation-review.js";

const current: ParticipationSettings = {
  choice: { participationModeSettingsSource: "project_inherited" },
  projectParticipationMode: "email_verification",
  effectiveParticipationMode: "email_verification",
  isLocked: false,
  preferences: {
    language: { languageSettingsSource: "project_inherited" },
    isIndexed: true,
    conversationEmailUpdateEnabledOverride: null,
  },
  defaults: {
    directoryVisibility: "listed",
    language: {
      dynamicTranslationEnabled: false,
      additionalLanguageCodes: [],
    },
    emailUpdatesEnabled: true,
    canConfigureEmailUpdates: true,
    hasContactEmail: true,
    preModerationEnabled: false,
  },
};
const update = () => undefined;
const legacy: ParticipationSettings = {
  ...current,
  projectParticipationMode: "guest",
  effectiveParticipationMode: "guest",
};
const blocked = {
  kind: "blocked",
  message: m.email_updates_require_verification(),
};

test("a mode override must respect inherited email updates unless disabled in the same edit", () => {
  const choice: ParticipationSettings["choice"] = {
    participationModeSettingsSource: "conversation_override",
    participationMode: "guest",
  };
  const draft = { expected: current.choice, choice };
  expect(reviewParticipation({ current, draft, update })).toEqual(blocked);
  const preferences = {
    expected: current.preferences,
    changes: { conversationEmailUpdateEnabledOverride: false },
  };
  expect(
    reviewParticipation({ current, draft: { ...draft, preferences }, update }),
  ).toMatchObject({
    kind: "ready",
    change: { participation: { choice, preferences } },
  });
});

test("legacy guest participation survives unrelated edits but not a new participation source", () => {
  const draft = {
    expected: current.choice,
    choice: current.choice,
    preferences: {
      expected: current.preferences,
      changes: { isIndexed: false },
    },
  };
  expect(reviewParticipation({ current: legacy, draft, update })).toMatchObject(
    {
      kind: "ready",
      change: { participation: draft },
    },
  );
  expect(
    reviewParticipation({
      current: legacy,
      draft: {
        ...draft,
        choice: {
          participationModeSettingsSource: "conversation_override",
          participationMode: "guest",
        },
      },
      update,
    }),
  ).toEqual(blocked);
});

test.each([
  { previous: false, next: null },
  { previous: false, next: true },
  { previous: null, next: true },
  { previous: true, next: null },
])(
  "guest participation blocks an enabled email override change from $previous to $next",
  ({ previous, next }) => {
    const preferences = {
      ...legacy.preferences,
      conversationEmailUpdateEnabledOverride: previous,
    };
    expect(
      reviewParticipation({
        current: { ...legacy, preferences },
        draft: {
          expected: legacy.choice,
          choice: legacy.choice,
          preferences: {
            expected: preferences,
            changes: { conversationEmailUpdateEnabledOverride: next },
          },
        },
        update,
      }),
    ).toEqual(blocked);
  },
);
