import type { PostApiV1ConversationManagementSurveyGetResponse as Survey } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";
import { surveyChanges } from "$logic/agora/draft-settings-review.js";
import { projectSurveysMatch } from "$logic/agora/project-survey.js";
import type {
  PublishedMethod,
  PublishedReview,
} from "$logic/agora/published-activity-review.js";
import type { EditChoice } from "$logic/shared/compare-edit.js";

import { activitySurveyToConfig } from "./activity-survey-config.js";
import { presentDraftConflict } from "./draft-conflict-presentation.js";
import type { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";
import { publishedSettingsDecisions } from "./published-settings-decisions.js";

type Draft = NonNullable<
  ReturnType<typeof getPublishedPreviewSettings>["survey"]["current"]
>;
type Config = Survey["surveyConfig"];

export function changedSurvey(draft: Draft) {
  const { original, survey, displays } = draft;
  const displayChanged = survey?.questions.some(
    ({ id }) => (displays[id] ?? "auto") !== (original.displays[id] ?? "auto"),
  );
  return !displayChanged &&
    projectSurveysMatch({ from: original.survey, to: survey })
    ? undefined
    : draft;
}

// Structure (order, additions and removals) is one dependent change. Restoring
// it must keep separately edited questions, including their display choices.
function undoSurvey({
  draft,
  questionSlugId,
}: {
  draft: Draft;
  questionSlugId?: string;
}) {
  const { original, survey } = draft;
  const originals = new Map(original.survey?.questions.map((q) => [q.id, q]));
  const edits = new Map(survey?.questions.map((q) => [q.id, q]));
  const displays = { ...original.displays, ...draft.displays };
  const order = questionSlugId ? survey : original.survey;
  const questions = order?.questions.map((question) => {
    const id = question.id;
    if (questionSlugId && original.questionSlugIds[id] === questionSlugId) {
      displays[id] = original.displays[id];
      return originals.get(id) ?? question;
    }
    return edits.get(id) ?? question;
  });
  return changedSurvey({
    ...draft,
    displays,
    survey: questions ? { questions } : undefined,
  });
}

// Compare the actual merged proposal with the fresh authorized definition.
// Editor UUIDs are positional and cannot identify rows across two reads.
function impact({ current, next }: { current: Survey; next: Config }) {
  const before = current.surveyConfig?.questions ?? [];
  const previous = new Map(before.map((q) => [q.questionSlugId, q]));
  const retained = new Map(next?.questions.map((q) => [q.questionSlugId, q]));
  const removed: string[] = [];
  for (const old of before) {
    const question = retained.get(old.questionSlugId);
    if (!question) removed.push(old.questionText);
    else {
      const options = new Set(question.options.map((o) => o.optionSlugId));
      for (const option of old.options)
        if (!options.has(option.optionSlugId))
          removed.push(`${old.questionText} — ${option.optionText}`);
    }
  }
  const changed: string[] = [];
  let recheck = false;
  for (const q of next?.questions ?? []) {
    const old = previous.get(q.questionSlugId);
    const answerChanged =
      !old ||
      q.textChangeIsSemantic === true ||
      old.constraints.minSelections !== q.constraints.minSelections ||
      old.constraints.maxSelections !== q.constraints.maxSelections ||
      old.options.length !== q.options.length ||
      q.options.some(
        (option) =>
          option.textChangeIsSemantic === true || !option.optionSlugId,
      );
    if (answerChanged || old.isRequired !== q.isRequired)
      changed.push(q.questionText);
    if (answerChanged || (q.isRequired && !old.isRequired)) recheck = true;
  }
  return [
    ...(removed.length ? [m.activity_survey_retiring(), ...removed] : []),
    ...(changed.length ? [m.activity_survey_changed(), ...changed] : []),
    ...(recheck ? [m.activity_survey_recheck()] : []),
    ...(recheck && current.affectsVotes
      ? [m.participant_counts_required_survey()]
      : []),
  ].join("\n");
}

export function reviewPublishedSurvey({
  draft,
  current,
  method,
  update,
  choices,
}: {
  draft: Draft;
  current: Survey;
  method: PublishedMethod;
  update: (next: Draft | undefined) => void;
  choices?: ReadonlyMap<string, EditChoice>;
}): PublishedReview {
  if (current.access !== "edit")
    return {
      kind: "blocked",
      message:
        current.access === "closed"
          ? m.participant_activity_closed()
          : m.activity_survey_locked(),
    };
  const { keepMine, conflicts, summary } = publishedSettingsDecisions({
    choices,
    undo(value) {
      update(
        undoSurvey({
          draft,
          questionSlugId:
            value.field === "surveyQuestion" ? value.id : undefined,
        }),
      );
    },
  });
  const originals = [...draft.original.originals.values()];
  const original = originals.length
    ? {
        questions: originals.map(({ question }) => ({
          ...question,
          isPublicAggregateSuppressionEnabled:
            question.isPublicAggregateSuppressionEnabled ?? true,
        })),
      }
    : null;
  const mine = activitySurveyToConfig({
    survey: draft.survey,
    displays: draft.displays,
    originals: draft.original.originals,
  });
  const validation = { blocked: false };
  const surveyConfig = surveyChanges({
    original,
    current: current.surveyConfig,
    mine,
    decisions: {
      keepMine,
      block: () => {
        validation.blocked = true;
      },
    },
  });
  if (validation.blocked)
    return { kind: "blocked", message: m.activity_survey_conflict() };
  if (conflicts.length)
    return {
      kind: "conflict",
      conflicts,
      resolve: (choices) =>
        reviewPublishedSurvey({ draft, current, method, update, choices }),
    };
  if (surveyConfig === undefined) return { kind: "satisfied" };
  const structure = summary.find((item) => item.key === "surveyConfig");
  if (structure) {
    const display = presentDraftConflict({
      conflict: {
        key: structure.key,
        field: "surveyConfig",
        original,
        current: current.surveyConfig,
        mine: surveyConfig,
      },
    });
    structure.after = display.mine.text ?? m.survey_empty();
  }
  const warning = impact({ current, next: surveyConfig });
  const last = summary.at(-1);
  if (last && warning) last.after += `\n\n${warning}`;
  return {
    kind: "ready",
    summary,
    change: {
      survey:
        method === "qv"
          ? { expectedSurveyConfig: current.surveyConfig, surveyConfig }
          : { expectedVersion: current.version, surveyConfig },
    },
  };
}
