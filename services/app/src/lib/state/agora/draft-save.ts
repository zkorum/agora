import type { DraftSaveReceipt } from "#lib/api/draft-save-recovery.js";

export type DraftSaveOperation = "saving" | "checking";

// Keep the receipt with the account's edits across Back/Forward. Never keep
// a write callback here: a remounted editor can only check the outcome.
export interface DraftSaveAttempt {
  kind: "unconfirmed" | "refreshing";
  receipt: DraftSaveReceipt;
}

export type PrioritizingDraftRequest =
  | { kind: "reading"; operation: "saving" }
  | (DraftSaveAttempt & { operation: DraftSaveOperation | undefined });
