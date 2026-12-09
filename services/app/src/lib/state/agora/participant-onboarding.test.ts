import { expect, it } from "vitest";

import { createParticipantOnboarding } from "./participant-onboarding.js";

const owner = { accountStatus: "visitor" } as const;
const scope = { projectSlug: "river", conversationId: "paths" };
const ask = {
  ...scope,
  mode: "email_verification",
  projectEmailUpdates: "ask",
  activityEmailUpdates: undefined,
  surveyRequired: false,
} as const;

it("shares project onboarding consent with the bell, without overwriting an activity override", () => {
  const session = createParticipantOnboarding(owner);
  const prefs = session.emailPreferences;
  prefs.confirmEmail();
  const step = session.nextStep(ask);
  if (step.kind !== "email_updates")
    throw new Error("Expected project consent");
  expect(step.scope).toBe("project");
  step.choose(true);
  expect(prefs.projectEnabled(scope.projectSlug)).toBe(true);
  expect(prefs.conversationChoice(scope)).toBe("inherit");
  prefs.saveConversation({ ...scope, choice: "off" });
  expect(prefs.projectEnabled(scope.projectSlug)).toBe(true);
  prefs.saveProject({ projectSlug: scope.projectSlug, enabled: false });
  prefs.saveProject({ projectSlug: scope.projectSlug, enabled: true });
  expect(prefs.conversationChoice(scope)).toBe("off");
  expect(session.nextStep({ ...ask, conversationId: "sibling" }).kind).toBe(
    "ready",
  );
  const other = createParticipantOnboarding(owner).emailPreferences;
  expect(other.verified).toBe(false);
  expect(other.projectEnabled(scope.projectSlug)).toBe(false);
  expect(other.conversationChoice(scope)).toBe("inherit");
});

it("honors an explicit follow-project choice without answering for siblings or other projects", () => {
  const session = createParticipantOnboarding(owner);
  session.confirmMockVerification("email");
  const activityAsk = {
    ...ask,
    projectEmailUpdates: "off",
    activityEmailUpdates: "ask",
  } as const;
  const step = session.nextStep(activityAsk);
  if (step.kind !== "email_updates")
    throw new Error("Expected activity consent");
  expect(step.scope).toBe("conversation");
  step.choose(true);
  expect(session.emailPreferences.conversationChoice(scope)).toBe("on");
  expect(session.emailPreferences.projectEnabled(scope.projectSlug)).toBe(
    false,
  );
  session.emailPreferences.saveConversation({ ...scope, choice: "inherit" });
  expect(session.nextStep(activityAsk).kind).toBe("ready");
  expect(
    session.nextStep({ ...activityAsk, conversationId: "sibling" }).kind,
  ).toBe("email_updates");
  expect(
    session.nextStep({ ...activityAsk, projectSlug: "elsewhere" }).kind,
  ).toBe("email_updates");
});

it.each([false, true])(
  "does not ask for an activity override when a participant already set the project default to %s",
  (enabled) => {
    const session = createParticipantOnboarding(owner);
    session.emailPreferences.confirmEmail();
    session.emailPreferences.saveProject({
      projectSlug: scope.projectSlug,
      enabled,
    });
    expect(
      session.nextStep({
        ...ask,
        projectEmailUpdates: "off",
        activityEmailUpdates: "ask",
      }).kind,
    ).toBe("ready");
    expect(session.emailPreferences.conversationChoice(scope)).toBe("inherit");
  },
);
