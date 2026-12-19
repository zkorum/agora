import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";
import {
  comparedBy,
  type Decisions,
  type DraftEdits,
  draftFields,
  type Gathering,
  type Settings,
} from "./draft-edit-comparison.js";

interface SettingsScope {
  draft: Pick<Gathering, "draftSlugId" | "projectSlugId" | "revision">;
  settings: Settings;
  defaults: ReturnType<typeof Dto.conversationSettingsDefaults.parse>;
  projectParticipationMode: ParticipationMode;
}
export type SettingsEdits = DraftEdits<SettingsScope, Partial<Settings>>;
type Survey = Settings["surveyConfig"];
type Question = NonNullable<Survey>["questions"][number];
type ResolvedGathering = Extract<
  ReturnType<typeof Dto.resolveGatheringDraftResponse.parse>,
  { kind: "draft" }
>;
type GatheringChange = ReturnType<
  typeof Dto.saveGatheringDraftRequest.parse
>["change"];
export type GatheringEdits = DraftEdits<
  Pick<ResolvedGathering, "draft" | "amendmentSource">,
  GatheringChange
>;
type Setup = NonNullable<GatheringChange["responseSetup"]>;

export function languageKey(
  choice: Settings["language"] | GatheringChange["languageChoice"],
) {
  const value =
    choice &&
    ("multilingualSetting" in choice
      ? choice.multilingualSetting
      : "setting" in choice
        ? choice.setting
        : undefined);
  return (
    value &&
    JSON.stringify([
      value.dynamicTranslationEnabled,
      [...value.additionalLanguageCodes].sort(),
    ])
  );
}

export function participationKey(value: Settings["participation"] | undefined) {
  return value?.participationModeSettingsSource === "conversation_override"
    ? value.participationMode
    : "project_inherited";
}

type EmailSettings = Pick<
  Settings,
  "participation" | "conversationEmailUpdateEnabledOverride"
>;

export function emailUpdateSettingsIssue({
  current,
  next,
  defaults,
  projectParticipationMode,
}: Pick<SettingsScope, "defaults" | "projectParticipationMode"> & {
  current: EmailSettings;
  next: EmailSettings;
}) {
  const enabled =
    next.conversationEmailUpdateEnabledOverride ?? defaults.emailUpdatesEnabled;
  if (!enabled) return;
  const emailChanged =
    next.conversationEmailUpdateEnabledOverride !==
    current.conversationEmailUpdateEnabledOverride;
  const choice = participationKey(next.participation);
  const mode =
    choice === "project_inherited" ? projectParticipationMode : choice;
  // Older activities may reach only some participants. Changing the source
  // is a new choice even if the project currently requires the same mode.
  if (
    mode !== "email_verification" &&
    (emailChanged || choice !== participationKey(current.participation))
  )
    return "email-verification";
  if (!defaults.hasContactEmail) return "contact";
}

function displayOrder<T extends { displayOrder: number }>(rows: readonly T[]) {
  return [...rows].sort((a, b) => a.displayOrder - b.displayOrder);
}

// Draft surveys can contain unslugged questions and options. Index-based
// editor UUIDs are not persisted identities. Never zip two versions by index.
function questionKey(q: Question) {
  return JSON.stringify([
    q.questionSlugId,
    q.questionText,
    q.isRequired,
    q.choiceDisplay,
    q.isPublicAggregateSuppressionEnabled,
    q.textChangeIsSemantic ?? false,
    q.constraints.minSelections,
    q.constraints.maxSelections,
    displayOrder(q.options).map((option) => [
      option.optionSlugId,
      option.optionText,
      option.allowsText ?? false,
      option.textChangeIsSemantic ?? false,
    ]),
  ]);
}
export function surveyKey(value: Survey) {
  return (
    value && JSON.stringify(displayOrder(value.questions).map(questionKey))
  );
}

function removedOptions({
  original,
  current,
  retiredIds,
}: {
  original: readonly Question[];
  current: readonly Question[];
  retiredIds?: ReadonlySet<string>;
}) {
  const ids = (questions: readonly Question[]) =>
    new Set(
      questions.flatMap((q) => q.options.map((option) => option.optionSlugId)),
    );
  const before = ids(original);
  const active = ids(current);
  return ({ optionSlugId }: Question["options"][number]) =>
    optionSlugId !== undefined &&
    (retiredIds?.has(optionSlugId) === true ||
      !before.has(optionSlugId) ||
      !active.has(optionSlugId));
}

export function surveyChanges({
  original,
  current,
  mine,
  retiredIds,
  decisions,
}: DraftEdits<Survey, Survey> & { decisions: Decisions }) {
  const prior = new Map(original?.questions.map((q) => [q.questionSlugId, q]));
  const active = new Map(current?.questions.map((q) => [q.questionSlugId, q]));
  const shared = new Map<string, Question>();
  const anonymous = (survey: Survey) =>
    survey?.questions.filter((q) => q.questionSlugId === undefined) ?? [];
  const removedAnonymousOption = removedOptions({
    original: anonymous(original),
    current: anonymous(current),
    retiredIds,
  });
  let structureRestricted = false;
  for (const question of mine?.questions ?? []) {
    const id = question.questionSlugId;
    if (id === undefined) {
      // An anonymous question has no safe counterpart. Its whole structure
      // competes, but a retired option still cannot be reintroduced.
      if (question.options.some(removedAnonymousOption))
        structureRestricted = true;
      continue;
    }
    const before = prior.get(id);
    const latest = active.get(id);
    if (!before || !latest) {
      structureRestricted = true;
      continue;
    }
    if (shared.has(id)) decisions.block("identity");
    const removed =
      retiredIds?.has(id) === true ||
      question.options.some(
        removedOptions({ original: [before], current: [latest], retiredIds }),
      );
    const values = { original: before, current: latest, mine: question };
    const keep = decisions.keepMine({
      field: "surveyQuestion",
      id,
      ...values,
      comparison: comparedBy({ ...values, normalize: questionKey }),
      mineUnavailable: removed
        ? "removed"
        : latest.isPublicAggregateSuppressionEnabled &&
            !question.isPublicAggregateSuppressionEnabled
          ? "privacy"
          : undefined,
    });
    shared.set(id, keep ? question : latest);
  }
  // Only order, changes in membership and anonymous questions remain in
  // the structural decision. Preserve each independently resolved question.
  function project(survey: Survey) {
    if (!survey || !shared.size) return survey;
    return {
      questions: survey.questions.map((q) => {
        const selected = q.questionSlugId && shared.get(q.questionSlugId);
        return selected ? { ...selected, displayOrder: q.displayOrder } : q;
      }),
    };
  }
  const projected = {
    original: project(original),
    current: project(current),
    mine: project(mine),
  };
  const useMine = decisions.keepMine({
    field: "surveyConfig",
    original,
    current,
    mine,
    comparison: comparedBy({ ...projected, normalize: surveyKey }),
    mineUnavailable: structureRestricted ? "removed" : undefined,
  });
  const selected = useMine ? projected.mine : projected.current;
  return surveyKey(selected) === surveyKey(current) ? undefined : selected;
}

export function settingsChanges({
  original: { settings: original },
  current: { settings: current, defaults },
  mine,
  retiredIds,
  decisions,
}: SettingsEdits & { decisions: Decisions }): Partial<Settings> {
  const changes: Partial<Settings> = {};
  const { keepMine, block } = decisions;
  const field = draftFields({ original, current, mine });
  if (keepMine(field({ field: "participation", normalize: participationKey })))
    changes.participation = mine.participation;
  if (keepMine(field({ field: "language", normalize: languageKey })))
    changes.language = mine.language;
  if (keepMine(field("isIndexed"))) changes.isIndexed = mine.isIndexed;
  const approval = field("preModerationEnabledOverride");
  if (
    approval &&
    keepMine({
      ...approval,
      mineUnavailable:
        approval.original !== undefined && approval.current === undefined
          ? "removed"
          : undefined,
    })
  ) {
    if (current.preModerationEnabledOverride === undefined)
      block("unsupported");
    changes.preModerationEnabledOverride = mine.preModerationEnabledOverride;
  }
  if (keepMine(field("conversationEmailUpdateEnabledOverride"))) {
    if (!defaults.canConfigureEmailUpdates) block("email-permission");
    changes.conversationEmailUpdateEnabledOverride =
      mine.conversationEmailUpdateEnabledOverride;
  }
  if (mine.surveyConfig !== undefined) {
    const values = {
      original: original.surveyConfig,
      current: current.surveyConfig,
      mine: mine.surveyConfig,
    };
    const survey = surveyChanges({ ...values, retiredIds, decisions });
    if (survey !== undefined) changes.surveyConfig = survey;
  }
  return changes;
}

function formatKey(format: Setup["responseFormat"]) {
  return JSON.stringify(
    format.map((f) => [
      f.fieldId,
      f.label.trim(),
      f.required,
      f.characterLimit,
    ]),
  );
}
function setupKey(value: Setup) {
  const optional = new Set(
    value.responseFormat.filter((f) => !f.required).map((f) => f.fieldId),
  );
  return JSON.stringify([
    formatKey(value.responseFormat),
    value.seedGatheringResponses.map((answers) =>
      // The shared answer parser fills omitted optional answers with "".
      answers
        .filter(
          (answer) => answer.value !== "" || !optional.has(answer.fieldId),
        )
        .sort((a, b) => a.fieldId.localeCompare(b.fieldId))
        .map((answer) => [answer.fieldId, answer.value]),
    ),
  ]);
}
function setup(change: Gathering["change"]): Setup {
  return {
    responseFormat: change.responseFormat,
    seedGatheringResponses: change.seedGatheringResponses,
  };
}

function resultsVisibility(change: Gathering["change"]) {
  return (
    change.communityResultsVisibility ??
    (change.responseVisibility === "facilitators"
      ? "facilitators_only"
      : "everyone")
  );
}

export function gatheringChanges({
  original,
  current,
  mine,
  retiredIds,
  decisions,
}: GatheringEdits & { decisions: Decisions }) {
  const before = original.draft.change;
  const latest = current.draft.change;
  const source = current.amendmentSource;
  const changes: GatheringChange = {};
  const { block, keepMine } = decisions;
  const field = draftFields({ original: before, current: latest, mine });
  if (mine.responseSetup !== undefined) {
    const values = {
      original: setup(before),
      current: setup(latest),
      mine: mine.responseSetup,
    };
    const fields = new Set(before.responseFormat.map((field) => field.fieldId));
    const active = new Set(latest.responseFormat.map((field) => field.fieldId));
    const removed = mine.responseSetup.responseFormat.some(
      ({ fieldId }) =>
        retiredIds?.has(fieldId) === true ||
        (fields.has(fieldId) && !active.has(fieldId)),
    );
    if (
      keepMine({
        field: "responseSetup",
        ...values,
        comparison: comparedBy({ ...values, normalize: setupKey }),
        mineUnavailable: removed ? "removed" : undefined,
      })
    ) {
      if (
        source &&
        formatKey(latest.responseFormat) !==
          formatKey(mine.responseSetup.responseFormat)
      )
        block("source");
      try {
        const parse = createGatheringAnswerParser(
          mine.responseSetup.responseFormat,
        );
        for (const answers of mine.responseSetup.seedGatheringResponses)
          parse(answers);
      } catch {
        block("response-setup");
      }
      changes.responseSetup = mine.responseSetup;
    }
  }
  if (keepMine(field("allowNewResponses")))
    changes.allowNewResponses = mine.allowNewResponses;
  if (keepMine(field("closeSourceOnPublish"))) {
    if (!source) block("source");
    changes.closeSourceOnPublish = mine.closeSourceOnPublish;
  }
  if (
    mine.communityResultsVisibility !== undefined &&
    keepMine({
      field: "communityResultsVisibility",
      original: resultsVisibility(before),
      current: resultsVisibility(latest),
      mine: mine.communityResultsVisibility,
    })
  ) {
    if (source) block("source");
    changes.communityResultsVisibility = mine.communityResultsVisibility;
  }
  if (keepMine(field("responseVisibility"))) {
    // Standalone activities with an explicit disclosure policy must use
    // communityResultsVisibility, not its lossy two-value projection.
    if (!source && latest.communityResultsVisibility !== undefined)
      block("unsupported");
    if (
      source?.responseVisibility === "facilitators" &&
      mine.responseVisibility === "everyone"
    )
      block("source");
    changes.responseVisibility = mine.responseVisibility;
  }
  if (
    mine.responseVisibility !== undefined &&
    mine.communityResultsVisibility !== undefined
  )
    block("unsupported");
  if (
    original.amendmentSource?.conversationSlugId !==
      source?.conversationSlugId &&
    Object.keys(changes).length
  )
    block("source");
  if (keepMine(field({ field: "participation", normalize: participationKey })))
    changes.participation = mine.participation;
  if (keepMine(field({ field: "languageChoice", normalize: languageKey })))
    changes.languageChoice = mine.languageChoice;
  return changes;
}
