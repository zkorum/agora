import type {
  ResultsVisibility,
  VisibilityMethod,
} from "#lib/api/results-visibility.js";
import * as m from "#lib/paraglide/messages.js";
import type {
  PublishedChange,
  PublishedConflict,
  PublishedReview,
} from "$logic/agora/published-activity-review.js";
import { compareEdit } from "$logic/shared/compare-edit.js";

export function visibilityQuestion(method: VisibilityMethod) {
  return {
    comparisons: m.comparison_results_visibility_question,
    gathering: m.gathering_response_visibility_question,
    mapping: m.mapping_results_visibility_question,
    qv: m.qv_tally_visibility_question,
  }[method]();
}

export function visibilityLabel({
  method,
  value,
}: {
  method: VisibilityMethod;
  value: ResultsVisibility;
}) {
  switch (value) {
    case "everyone":
      return method === "gathering"
        ? m.gathering_visibility_from_start()
        : m.comparison_results_visibility_as_available();
    case "while_closed":
      return method === "qv"
        ? m.qv_tally_visibility_link()
        : m.gathering_visibility_while_closed();
    case "facilitators_only":
      return m.conversation_settings_facilitators();
  }
}

function reviewField({
  decision,
  conflict,
  change,
  undo,
}: {
  decision: ReturnType<typeof compareEdit>;
  conflict: PublishedConflict;
  change: PublishedChange;
  undo: () => void;
}): PublishedReview {
  if (decision === "current") return { kind: "satisfied" };
  const { key, label, current: before, mine: after } = conflict;
  const ready: PublishedReview = {
    kind: "ready",
    change,
    summary: [{ key, label, before, after, undo }],
  };
  if (decision === "mine") return ready;
  return {
    kind: "conflict",
    conflicts: [conflict],
    resolve(choices) {
      const choice = choices.get(key);
      if (!choice) throw new Error("Missing result setting choice");
      return choice === "mine" ? ready : { kind: "satisfied" };
    },
  };
}

export function reviewVisibility({
  method,
  original,
  current,
  mine,
  undo,
}: {
  method: VisibilityMethod;
  original: ResultsVisibility;
  current: ResultsVisibility;
  mine: ResultsVisibility;
  undo: () => void;
}): PublishedReview {
  if (method === "qv" && (mine === "everyone" || current === "everyone"))
    return { kind: "blocked", message: m.published_comparison_stale_edit() };
  return reviewField({
    decision: compareEdit({ original, current, mine }),
    conflict: {
      key: "visibility",
      label: visibilityQuestion(method),
      original: visibilityLabel({ method, value: original }),
      current: visibilityLabel({ method, value: current }),
      mine: visibilityLabel({ method, value: mine }),
    },
    change: { setup: { visibility: { expected: current, visibility: mine } } },
    undo,
  });
}
