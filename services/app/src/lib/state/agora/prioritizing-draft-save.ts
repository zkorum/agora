export interface DraftSaveReceipt {
  draftSlugId: string;
  saveId: string;
  expectedRevision: number;
}

// Keep the receipt with the account's edits across Back/Forward. Never keep
// a write callback here: a remounted editor can only check the outcome.
export type PrioritizingDraftRequest =
  | { kind: "reading"; busy: true }
  | {
      kind: "unconfirmed" | "refreshing";
      receipt: DraftSaveReceipt;
      busy: boolean;
    };
