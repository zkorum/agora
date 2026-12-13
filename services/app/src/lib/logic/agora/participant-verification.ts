import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";

export type PracticeVerificationMethod = "email" | "phone";

export const practiceVerificationMethods = {
  account_required: ["email", "phone"],
  email_verification: ["email"],
  strong_verification: ["phone"],
} as const satisfies Record<
  Exclude<ParticipationMode, "guest">,
  readonly [PracticeVerificationMethod, ...PracticeVerificationMethod[]]
>;

export function requiredParticipantVerification({
  mode,
  verifiedMethods,
}: {
  mode: ParticipationMode;
  verifiedMethods: ReadonlySet<PracticeVerificationMethod>;
}): Exclude<ParticipationMode, "guest"> | undefined {
  if (mode === "guest") return undefined;
  return practiceVerificationMethods[mode].some((method) =>
    verifiedMethods.has(method),
  )
    ? undefined
    : mode;
}
