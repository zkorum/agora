import * as m from "#lib/paraglide/messages.js";
import type {
  Decisions,
  DraftEditConflict,
} from "$logic/agora/draft-edit-comparison.js";
import type {
  PublishedConflict,
  PublishedSummary,
} from "$logic/agora/published-activity-review.js";
import { compareEdit, type EditChoice } from "$logic/shared/compare-edit.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

import { presentDraftConflict } from "./draft-conflict-presentation.js";

function invalidationUnavailable(value: DraftEditConflict) {
  if (value.field !== "surveyQuestion") return false;
  const { mine, current } = value;
  return (
    (mine.textChangeIsSemantic === true &&
      mine.questionText === current.questionText) ||
    mine.options.some(
      (option) =>
        option.textChangeIsSemantic &&
        current.options.some(
          (saved) =>
            saved.optionSlugId === option.optionSlugId &&
            saved.optionText === option.optionText,
        ),
    )
  );
}

// Draft and published settings share the same fields, slug identities and
// privacy constraints. Only published Review needs per-change undo callbacks.
export function publishedSettingsDecisions({
  choices,
  undo,
}: {
  choices?: ReadonlyMap<string, EditChoice>;
  undo: (value: DraftEditConflict) => void;
}) {
  const conflicts: PublishedConflict[] = [];
  const summary: PublishedSummary[] = [];
  const keepMine: Decisions["keepMine"] = (decision) => {
    if (!decision) return false;
    const { comparison, ...values } = decision;
    const outcome = compareEdit<unknown>(comparison ?? values);
    if (outcome === "current") return false;
    const key = "id" in values ? `${values.field}:${values.id}` : values.field;
    const conflict = { ...values, key };
    const display = presentDraftConflict({ conflict });
    const label =
      values.field === "surveyQuestion"
        ? `${display.label} · ${m.project_survey_question({ number: formatExactAmount(values.mine.displayOrder + 1) })}`
        : display.label;
    const mineUnavailable =
      display.mineUnavailable ??
      (invalidationUnavailable(conflict)
        ? m.project_survey_conflict_invalidation()
        : undefined);
    const current = display.current.text ?? m.editor_conflict_empty();
    const mine = display.mine.text ?? m.editor_conflict_empty();
    if (outcome === "conflict" || mineUnavailable) {
      const choice = choices?.get(key);
      if (choice === "current") return false;
      if (choice !== "mine" || mineUnavailable) {
        conflicts.push({
          key,
          label,
          mineUnavailable,
          original: display.original.text ?? m.editor_conflict_empty(),
          current,
          mine,
        });
        return false;
      }
    }
    summary.push({
      key,
      label,
      before: current,
      after: mine,
      undo: () => {
        undo(conflict);
      },
    });
    return true;
  };
  return { keepMine, conflicts, summary };
}
