import type { ProjectManagementSettings } from "#lib/api/project-management-settings.js";
import * as m from "#lib/paraglide/messages.js";
import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
import { projectSurveysMatch } from "$logic/agora/project-survey.js";
import {
  compareEdit,
  type EditChoice,
  type EditValues,
} from "$logic/shared/compare-edit.js";
import { displayLanguages } from "$logic/shared/display-language.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

import {
  finalizeSurveyEdit,
  nextSurveySemanticVersion,
  type ProjectSurvey,
  type ProjectSurveyQuestion,
} from "../../../../../shared/src/projectSurvey.js";
import { normalizeEmail } from "../../../../../shared/src/types/zod-email.js";
import {
  describeSurveyOption,
  projectParticipationModeLabel,
} from "./project-presentation.js";

type Settings = ProjectManagementSettings;
type ContactField = keyof NonNullable<Settings["contact"]>;
export const contactLabels: readonly [ContactField, () => string][] = [
  ["email", m.project_create_contact_email],
  ["firstName", m.project_create_contact_first_name],
  ["lastName", m.project_create_contact_last_name],
  ["roleLabel", m.project_create_contact_role],
  ["websiteUrl", m.project_create_contact_website],
];

export function contactFields(contact: Settings["contact"]) {
  return {
    email: contact?.email ?? "",
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    roleLabel: contact?.roleLabel ?? "",
    websiteUrl: contact?.websiteUrl ?? "",
  };
}

export type ProjectDefaults = Pick<
  Settings,
  | "participationMode"
  | "emailUpdatesEnabled"
  | "preModerationEnabled"
  | "languageSettings"
>;

function projectDefaults({
  participationMode,
  emailUpdatesEnabled,
  preModerationEnabled,
  languageSettings,
}: ProjectDefaults): ProjectDefaults {
  return {
    participationMode,
    emailUpdatesEnabled,
    preModerationEnabled,
    languageSettings: {
      ...languageSettings,
      targetLanguageCodes: [...languageSettings.targetLanguageCodes],
    },
  };
}

export function createProjectSettingsDraft(baseline: Settings) {
  return {
    baseline,
    defaults: projectDefaults(baseline),
    projectTitle: baseline.projectTitle,
    body: baseline.body,
    contact: contactFields(baseline.contact),
    survey: baseline.survey,
  };
}
export type ProjectSettingsDraft = ReturnType<
  typeof createProjectSettingsDraft
>;
type ProjectDefaultsDraft = ProjectDefaults & { opening: Settings };

type Key =
  | ContactField
  | "contact"
  | "projectTitle"
  | "body"
  | "survey"
  | `question:${string}`
  | "participationMode"
  | "languageSettings";
export type ProjectChoices = ReadonlyMap<Key, EditChoice>;
export interface ProjectConflictReview {
  kind: "conflict";
  current: Settings;
  conflicts: (EditValues<string> & {
    key: Key;
    label: string;
    mineUnavailable?: string;
  })[];
}

function projectReview(choices?: ProjectChoices) {
  const conflicts: ProjectConflictReview["conflicts"] = [];
  function select<T>({
    key,
    label,
    format,
    equals,
    mineUnavailable,
    ...values
  }: EditValues<T> & {
    key: Key;
    label: string;
    format: (value: T) => string;
    equals?: (pair: { left: T; right: T }) => boolean;
    mineUnavailable?: string;
  }) {
    const result = compareEdit({ ...values, equals });
    if (result !== "conflict") return values[result];
    const choice = choices?.get(key);
    if (choice && !(choice === "mine" && mineUnavailable))
      return values[choice];
    conflicts.push({
      key,
      label,
      original: format(values.original),
      current: format(values.current),
      mine: format(values.mine),
      mineUnavailable,
    });
    // The candidate is never used while any choices are missing.
    return values.current;
  }
  return { conflicts, select };
}

type Select = ReturnType<typeof projectReview>["select"];
const plainText = (value: string) => value;
const toggle = (enabled: boolean) =>
  enabled
    ? m.project_create_dynamic_translation_on()
    : m.project_create_dynamic_translation_off();

export function reviewProjectDefaults({
  draft,
  current,
  choices,
}: {
  draft: ProjectDefaultsDraft;
  current: Settings;
  choices?: ProjectChoices;
}): ProjectConflictReview | { kind: "ready"; draft: ProjectDefaults } {
  const { select, conflicts } = projectReview(choices);
  const { opening } = draft;
  const participationMode = select({
    key: "participationMode",
    label: m.project_create_authentication(),
    original: opening.participationMode,
    current: current.participationMode,
    mine: draft.participationMode,
    format: projectParticipationModeLabel,
  });
  const languageSettings = select({
    key: "languageSettings",
    label: m.project_create_languages(),
    original: opening.languageSettings,
    current: current.languageSettings,
    mine: draft.languageSettings,
    equals: ({ left, right }) =>
      left.dynamicTranslationEnabled === right.dynamicTranslationEnabled &&
      left.targetLanguageCodes.length === right.targetLanguageCodes.length &&
      left.targetLanguageCodes.every((code) =>
        right.targetLanguageCodes.includes(code),
      ),
    format: (value) =>
      [
        `${m.project_create_dynamic_translation()}: ${toggle(value.dynamicTranslationEnabled)}`,
        value.targetLanguageCodes
          .map((code) => displayLanguages[code].label)
          .join(", "),
      ].join("\n"),
  });
  // A two-valued switch can only be untouched, changed locally or satisfied.
  const emailUpdatesEnabled =
    draft.emailUpdatesEnabled === opening.emailUpdatesEnabled
      ? current.emailUpdatesEnabled
      : draft.emailUpdatesEnabled;
  const preModerationEnabled =
    draft.preModerationEnabled === opening.preModerationEnabled
      ? current.preModerationEnabled
      : draft.preModerationEnabled;
  if (conflicts.length) return { kind: "conflict", current, conflicts };
  return {
    kind: "ready",
    draft: projectDefaults({
      participationMode,
      emailUpdatesEnabled,
      preModerationEnabled,
      languageSettings,
    }),
  };
}

function reviewContact({
  draft,
  current,
  select,
}: {
  draft: ProjectSettingsDraft;
  current: Settings;
  select: Select;
}) {
  const original = contactFields(draft.baseline.contact);
  const latest = contactFields(current.contact);
  const mine = { ...draft.contact };
  function sameField(field: ContactField) {
    const normalize =
      field === "email" ? normalizeEmail : (text: string) => text.trim();
    return ({ left, right }: { left: string; right: string }) =>
      normalize(left) === normalize(right);
  }
  // Creation and removal affect the contact as a whole; never pair a new
  // contact's email with the former contact's personal details.
  if (!original.email || !latest.email || !mine.email.trim()) {
    return select({
      key: "contact",
      label: m.project_create_contact_heading(),
      original,
      current: latest,
      mine,
      equals: ({ left, right }) =>
        contactLabels.every(([field]) =>
          sameField(field)({ left: left[field], right: right[field] }),
        ),
      format: (value) =>
        contactLabels
          .flatMap(([field, label]) =>
            value[field] ? [`${label()}: ${value[field]}`] : [],
          )
          .join("\n"),
    });
  }
  for (const [field, label] of contactLabels) {
    mine[field] = select({
      key: field,
      label: label(),
      original: original[field],
      current: latest[field],
      mine: mine[field],
      equals: sameField(field),
      format: plainText,
    });
  }
  return mine;
}

function describeSurvey({
  value,
  before,
}: {
  value: ProjectSurvey | undefined;
  before: ReadonlyMap<string, ProjectSurveyQuestion>;
}) {
  return (
    value?.questions
      .map((question) => {
        const previous = before.get(question.id);
        return [
          question.prompt,
          ...((question.promptSemanticVersion ?? 1) >
          (previous?.promptSemanticVersion ?? 1)
            ? [m.survey_invalidate_question()]
            : []),
          question.multiple
            ? `${m.project_survey_multiple()} (${formatExactAmount(question.minSelections)}–${question.maxSelections === undefined ? "∞" : formatExactAmount(question.maxSelections)})`
            : m.project_survey_single(),
          `${m.survey_participant_answer_required()}: ${toggle(question.required)}`,
          `${m.survey_response_privacy()}: ${toggle(question.isPublicAggregateSuppressionEnabled)}`,
          ...question.options.map((option) => {
            const prior = previous?.options.find(({ id }) => id === option.id);
            return describeSurveyOption({
              label: option.label,
              allowsText: option.allowsText,
              invalidatesAnswers:
                (option.semanticVersion ?? 1) > (prior?.semanticVersion ?? 1),
            });
          }),
        ].join("\n");
      })
      .join("\n\n") ?? m.survey_empty()
  );
}

function reviewSurvey({
  original,
  current,
  mine,
  select,
}: EditValues<ProjectSurvey | undefined> & { select: Select }) {
  if (projectSurveysMatch({ from: original, to: mine })) return current;
  const proposed =
    mine && finalizeSurveyEdit({ confirmedSurvey: original, survey: mine });
  const equals = ({
    left,
    right,
  }: {
    left?: ProjectSurvey;
    right?: ProjectSurvey;
  }) => projectSurveysMatch({ from: left, to: right });
  const saved = new Map(
    current?.questions.map((question) => [question.id, question]),
  );
  const before = new Map(
    original?.questions.map((question) => [question.id, question]),
  );
  function unavailable(value: ProjectSurvey | undefined) {
    for (const question of value?.questions ?? []) {
      const latest = saved.get(question.id);
      if (
        (!latest && before.has(question.id)) ||
        (latest?.isPublicAggregateSuppressionEnabled &&
          !question.isPublicAggregateSuppressionEnabled)
      )
        return m.project_survey_conflict_restricted();
      // The server can invalidate answers only alongside a change to that
      // wording. Never offer an invalidation that finalization would drop.
      if (!latest) continue;
      if (
        question.prompt === latest.prompt &&
        (question.promptSemanticVersion ?? 1) >
          (latest.promptSemanticVersion ?? 1)
      )
        return m.project_survey_conflict_invalidation();
      for (const option of question.options) {
        const now = latest.options.find(({ id }) => id === option.id);
        if (
          now?.label === option.label &&
          (option.semanticVersion ?? 1) > (now.semanticVersion ?? 1)
        )
          return m.project_survey_conflict_invalidation();
      }
    }
  }
  const format = (value: ProjectSurvey | undefined) =>
    describeSurvey({ value, before });
  // Resolve surviving questions by ID, even across a reorder. Wording,
  // answer identities, limits and invalidation choices travel together.
  const shared = new Map<string, ProjectSurveyQuestion>();
  for (const [index, question] of (proposed?.questions ?? []).entries()) {
    const previous = before.get(question.id);
    const latest = saved.get(question.id);
    if (!previous || !latest) continue;
    const value = { questions: [question] };
    const selected = select({
      key: `question:${question.id}`,
      label: m.project_survey_question({
        number: formatExactAmount(index + 1),
      }),
      original: { questions: [previous] },
      current: { questions: [latest] },
      mine: value,
      equals,
      format,
      mineUnavailable: unavailable(value),
    });
    shared.set(question.id, selected.questions[0]);
  }
  // Compare order and membership together with any edits to a removed
  // question. Neither structural choice may revert a surviving question.
  function structure(value: ProjectSurvey | undefined) {
    return (
      value && {
        questions: value.questions.map(
          (question) => shared.get(question.id) ?? question,
        ),
      }
    );
  }
  const order = select({
    key: "survey",
    label: m.project_survey_heading(),
    original,
    current,
    mine: proposed,
    equals: ({ left, right }) =>
      equals({ left: structure(left), right: structure(right) }),
    format,
    mineUnavailable: unavailable(structure(proposed)),
  });
  const selected = structure(order);
  if (!selected) return;
  // Retain explicit invalidation intent even if someone else advanced a
  // wording version. The server still assigns the final semantic versions.
  return finalizeSurveyEdit({
    confirmedSurvey: current,
    survey: {
      questions: selected.questions.map((question) => {
        const latest = saved.get(question.id);
        const previous = before.get(question.id);
        if (!latest || !previous || question === latest) return question;
        return {
          ...question,
          promptSemanticVersion:
            (question.promptSemanticVersion ?? 1) >
            (previous.promptSemanticVersion ?? 1)
              ? nextSurveySemanticVersion(latest.promptSemanticVersion)
              : latest.promptSemanticVersion,
          options: question.options.map((option) => {
            const prior = previous.options.find(({ id }) => id === option.id);
            const now = latest.options.find(({ id }) => id === option.id);
            return {
              ...option,
              semanticVersion:
                (option.semanticVersion ?? 1) > (prior?.semanticVersion ?? 1)
                  ? nextSurveySemanticVersion(now?.semanticVersion)
                  : now?.semanticVersion,
            };
          }),
        };
      }),
    },
  });
}

export function reviewProjectSettings({
  draft,
  current,
  choices,
}: {
  draft: ProjectSettingsDraft;
  current: Settings;
  choices?: ProjectChoices;
}): ProjectConflictReview | { kind: "ready"; draft: ProjectSettingsDraft } {
  const { select, conflicts } = projectReview(choices);
  const { baseline } = draft;
  const projectTitle = select({
    key: "projectTitle",
    label: m.project_create_name(),
    original: baseline.projectTitle,
    current: current.projectTitle,
    mine: draft.projectTitle,
    equals: ({ left, right }) => left.trim() === right.trim(),
    format: plainText,
  });
  const body = select({
    key: "body",
    label: m.project_create_body(),
    original: baseline.body,
    current: current.body,
    mine: draft.body,
    equals: ({ left, right }) =>
      getProjectBodyStatus(left).html === getProjectBodyStatus(right).html,
    format: plainText,
  });
  const contact = reviewContact({ draft, current, select });
  const survey = reviewSurvey({
    original: baseline.survey,
    current: current.survey,
    mine: draft.survey,
    select,
  });
  const defaults = reviewProjectDefaults({
    draft: { opening: baseline, ...draft.defaults },
    current,
    choices,
  });
  if (defaults.kind === "conflict")
    return {
      kind: "conflict",
      current,
      conflicts: [...conflicts, ...defaults.conflicts],
    };
  if (conflicts.length) return { kind: "conflict", current, conflicts };
  return {
    kind: "ready",
    draft: {
      baseline: current,
      projectTitle,
      body,
      contact,
      survey,
      defaults: defaults.draft,
    },
  };
}
