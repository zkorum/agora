import { expect, it } from "vitest";

import { createParticipantOnboarding } from "$state/agora/participant-onboarding.js";

import { requiredParticipantVerification } from "./participant-verification.js";

it("accepts either practice credential for sign-in but requires the matching method for verification", () => {
  for (const method of ["phone", "email"] as const) {
    const verifiedMethods = new Set([method]);
    expect(
      requiredParticipantVerification({
        mode: "account_required",
        verifiedMethods,
      }),
    ).toBeUndefined();
    expect(
      requiredParticipantVerification({
        mode: "email_verification",
        verifiedMethods,
      }),
    ).toBe(method === "email" ? undefined : "email_verification");
    expect(
      requiredParticipantVerification({
        mode: "strong_verification",
        verifiedMethods,
      }),
    ).toBe(method === "phone" ? undefined : "strong_verification");
  }
});

it("starts each Preview as a new visitor", () => {
  const session = createParticipantOnboarding();
  const activity = {
    projectSlug: "project",
    conversationId: "activity",
    projectEmailUpdates: undefined,
    activityEmailUpdates: undefined,
    surveyRequired: false,
  };
  const account = { ...activity, mode: "account_required" } as const;
  const phone = { ...activity, mode: "strong_verification" } as const;
  expect(session.nextStep(account)).toEqual({
    kind: "verification",
    requirement: "account_required",
  });
  expect(session.nextStep({ ...activity, mode: "guest" })).toEqual({
    kind: "ready",
  });
  session.confirmVerification("phone");
  expect(session.nextStep(account)).toEqual({ kind: "ready" });
  expect(session.nextStep(phone)).toEqual({ kind: "ready" });
  expect(createParticipantOnboarding().nextStep(phone)).toEqual({
    kind: "verification",
    requirement: "strong_verification",
  });
});
