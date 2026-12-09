import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";

export type ParticipantAccountStatus =
  "visitor" | "guest" | "signed-in" | "signed-out";
export type MockVerificationMethod = "email" | "phone";

export const mockVerificationMethods = {
  account_required: ["email", "phone"],
  email_verification: ["email"],
  strong_verification: ["phone"],
} as const satisfies Record<
  Exclude<ParticipationMode, "guest">,
  readonly [MockVerificationMethod, ...MockVerificationMethod[]]
>;

export function requiredParticipantVerification({
  mode,
  accountStatus,
  verifiedMethods,
}: {
  mode: ParticipationMode;
  accountStatus: ParticipantAccountStatus;
  verifiedMethods: ReadonlySet<MockVerificationMethod>;
}): Exclude<ParticipationMode, "guest"> | undefined {
  switch (mode) {
    case "strong_verification":
      return verifiedMethods.has("phone") ? undefined : mode;
    case "email_verification":
      return verifiedMethods.has("email") ? undefined : mode;
    case "account_required":
      return accountStatus === "signed-in" || verifiedMethods.size > 0
        ? undefined
        : mode;
    case "guest":
      // Vue asks a known, signed-out account to sign in again even in guest mode.
      return accountStatus === "signed-out" && verifiedMethods.size === 0
        ? "account_required"
        : undefined;
  }
}
