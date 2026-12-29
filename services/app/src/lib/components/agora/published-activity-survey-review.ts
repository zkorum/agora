import type { PostApiV1ConversationManagementSurveyGetResponse as Survey } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";
import { surveyChanges } from "$logic/agora/draft-settings-review.js";
import { projectSurveysMatch } from "$logic/agora/project-survey.js";
import type {
  PublishedMethod,
  PublishedReview,
} from "$logic/agora/published-activity-review.js";
import type { EditChoice } from "$logic/shared/compare-edit.js";

import { surveyImpact } from "../../../../../shared/src/surveyChoice.js";
import { activitySurveyToConfig } from "./activity-survey-config.js";
import { presentDraftConflict } from "./draft-conflict-presentation.js";
import type { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";
import { publishedSettingsDecisions } from "./published-settings-decisions.js";

type Draft = NonNullable<
  ReturnType<typeof getPublishedPreviewSettings>["survey"]["current"]
>;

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
  const impact = surveyImpact({
    scope: "conversation",
    previous: current.surveyConfig?.questions ?? [],
    next: surveyConfig?.questions ?? [],
  });
  const { required, optional, removed } = impact;
  const warning = [
    ...(removed.length ? [m.activity_survey_retiring(), ...removed] : []),
    ...(required.length ? [m.activity_survey_changed(), ...required] : []),
    ...(optional.length
      ? [
          current.affectsVotes
            ? m.survey_impact_optional()
            : m.activity_survey_recheck(),
          ...optional,
        ]
      : []),
    ...(!required.length && !optional.length && !removed.length
      ? [m.survey_impact_cosmetic()]
      : []),
  ].join("\n");
  const last = summary.at(-1);
  if (last && warning) last.after += `\n\n${warning}`;
  return {
    kind: "ready",
    summary,
    surveyImpact: { ...impact, affectsVotes: current.affectsVotes },
    change: {
      survey:
        method === "qv"
          ? { expectedSurveyConfig: current.surveyConfig, surveyConfig }
          : { expectedVersion: current.version, surveyConfig },
    },
  };
}
