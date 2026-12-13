import type { ComparisonAnswer } from "../../../../../shared/src/types/zod.js";

// The network deadline is shared with QV in write-recovery.ts.
export const comparisonTiming = {
  advanceMs: 850,
  slowWriteMs: 2_000,
} as const;

type Answer = Readonly<Pick<ComparisonAnswer, "best" | "worst">>;
type BwsSelection = Partial<Answer>;

export function isCompleteSelection(choice: BwsSelection): choice is Answer {
  const { best, worst } = choice;
  return best !== undefined && worst !== undefined && best !== worst;
}

// Scoped to one offered task. A partial selection stays local, but clearing
// either end of a previously submitted choice requires cancelling that answer.
export function comparisonChange({
  selection,
  saved,
  laterAnswers,
}: {
  selection: BwsSelection;
  saved: Answer | undefined;
  laterAnswers: number;
}) {
  if (!isCompleteSelection(selection)) {
    if (!saved) return { kind: "incomplete" } as const;
    return { kind: "cancel", laterAnswers } as const;
  }
  if (saved?.best === selection.best && saved.worst === selection.worst)
    return { kind: "confirmed" } as const;
  return { kind: "save", answer: selection, laterAnswers } as const;
}

// The caller passes the latest local intent, even if an earlier write just
// succeeded. Only the current task can turn; a read-back never starts a write.
export function comparisonTurn({
  change,
  phase,
  advanceRequested,
  active,
}: {
  change: ReturnType<typeof comparisonChange>;
  phase: "idle" | "sending" | "checking" | "unconfirmed" | "interrupted";
  advanceRequested: boolean;
  active: boolean;
}) {
  if (phase === "unconfirmed") return "check-again";
  if (phase === "checking" || phase === "sending") return phase;
  if (!active || phase === "interrupted") return "stay";
  if (change.kind === "incomplete") return "stay";
  if (change.kind === "confirmed") return advanceRequested ? "advance" : "stay";
  return change.laterAnswers > 0 ? "confirm-removal" : change.kind;
}
