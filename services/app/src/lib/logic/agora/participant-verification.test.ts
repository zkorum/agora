import { expect, it } from "vitest";

import { createParticipantSession } from "$state/agora/workspace-projects.svelte.js";

import {
  type MockVerificationMethod,
  requiredParticipantVerification,
} from "./participant-verification.js";

it("distinguishes known guests and signed-out accounts from signed-in accounts", () => {
  const verifiedMethods = new Set<MockVerificationMethod>();
  const mode = "account_required";
  expect(
    requiredParticipantVerification({
      mode,
      accountStatus: "guest",
      verifiedMethods,
    }),
  ).toBe(mode);
  expect(
    requiredParticipantVerification({
      mode,
      accountStatus: "signed-in",
      verifiedMethods,
    }),
  ).toBeUndefined();
  expect(
    requiredParticipantVerification({
      mode: "guest",
      accountStatus: "signed-out",
      verifiedMethods,
    }),
  ).toBe(mode);
  expect(
    requiredParticipantVerification({
      mode: "guest",
      accountStatus: "visitor",
      verifiedMethods,
    }),
  ).toBeUndefined();
});

it("accepts either mock credential for sign-in but requires the matching method for verification", () => {
  const accountStatus = "visitor";
  for (const method of ["phone", "email"] as const) {
    const verifiedMethods = new Set([method]);
    expect(
      requiredParticipantVerification({
        mode: "account_required",
        accountStatus,
        verifiedMethods,
      }),
    ).toBeUndefined();
    expect(
      requiredParticipantVerification({
        mode: "email_verification",
        accountStatus,
        verifiedMethods,
      }),
    ).toBe(method === "email" ? undefined : "email_verification");
    expect(
      requiredParticipantVerification({
        mode: "strong_verification",
        accountStatus,
        verifiedMethods,
      }),
    ).toBe(method === "phone" ? undefined : "strong_verification");
  }
});

it("keeps mock verification with its owner and reads that owner's current sign-in status", () => {
  let accountStatus: "guest" | "signed-in" = "guest";
  const session = createParticipantSession({
    userId: "first",
    get accountStatus() {
      return accountStatus;
    },
    readUsername: () => Promise.resolve("first"),
  });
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
  accountStatus = "signed-in";
  expect(session.nextStep(account)).toEqual({ kind: "ready" });
  session.confirmMockVerification("phone");
  expect(session.nextStep(phone)).toEqual({ kind: "ready" });
  expect(createParticipantSession().nextStep(phone)).toEqual({
    kind: "verification",
    requirement: "strong_verification",
  });
});
