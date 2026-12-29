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

export function comparisonChange({
  selection,
  saved,
  conflicts,
}: {
  selection: BwsSelection;
  saved: Answer | undefined;
  conflicts: number;
}) {
  if (!isCompleteSelection(selection)) {
    if (!saved) return { kind: "incomplete" } as const;
    return { kind: "cancel" } as const;
  }
  if (saved?.best === selection.best && saved.worst === selection.worst)
    return { kind: "confirmed" } as const;
  return { kind: "save", answer: selection, conflicts } as const;
}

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
  return change.kind === "save" && change.conflicts > 0
    ? "confirm-removal"
    : change.kind;
}
