import type { VisibilityMethod } from "#lib/api/results-visibility.js";
import * as m from "#lib/paraglide/messages.js";
import type {
  DraftEditConflict,
  Settings,
} from "$logic/agora/draft-edit-comparison.js";
import type { EditValues } from "$logic/shared/compare-edit.js";
import { displayLanguages } from "$logic/shared/display-language.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";

import { htmlToCountedText } from "../../../../../shared/src/richText.js";
import { surveyDisplayOrder } from "./activity-survey-config.js";
import {
  describeSurveyOption,
  projectParticipationModeLabel,
} from "./project-presentation.js";
import {
  visibilityLabel,
  visibilityQuestion,
} from "./published-result-review.js";

type Question = NonNullable<Settings["surveyConfig"]>["questions"][number];
const toggle = (enabled: boolean | undefined) =>
  enabled
    ? m.project_create_dynamic_translation_on()
    : m.project_create_dynamic_translation_off();

function describeQuestion(q: Question) {
  const display = {
    auto: m.activity_survey_auto(),
    list: m.collection_list(),
    dropdown: m.activity_survey_dropdown(),
  };
  return [
    q.questionText,
    q.textChangeIsSemantic ? m.survey_invalidate_question() : "",
    `${m.project_survey_selection_limits()}: ${formatExactAmount(q.constraints.minSelections)}–${q.constraints.maxSelections === undefined ? "∞" : formatExactAmount(q.constraints.maxSelections)}`,
    `${m.activity_survey_display()}: ${display[q.choiceDisplay]}`,
    `${m.survey_participant_answer_required()}: ${toggle(q.isRequired)}`,
    `${m.survey_response_privacy()}: ${toggle(q.isPublicAggregateSuppressionEnabled)}`,
    ...surveyDisplayOrder(q.options).map((option) =>
      describeSurveyOption({
        label: option.optionText,
        allowsText: option.allowsText,
        invalidatesAnswers: option.textChangeIsSemantic ?? false,
      }),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

function describeLanguage(
  value: Extract<
    Settings["language"],
    { languageSettingsSource: "conversation_override" }
  >["multilingualSetting"],
) {
  return [
    `${m.project_create_dynamic_translation()}: ${toggle(value.dynamicTranslationEnabled)}`,
    value.additionalLanguageCodes
      .map((code) => displayLanguages[code].label)
      .join(", "),
  ]
    .filter(Boolean)
    .join("\n");
}

export function presentDraftConflict({
  conflict,
  itemLabels,
  visibilityMethod = "gathering",
}: {
  conflict: DraftEditConflict;
  itemLabels?: ReadonlyMap<string, string>;
  visibilityMethod?: VisibilityMethod;
}) {
  function present<T>({
    label,
    values,
    format,
    rich = false,
  }: {
    label: string;
    values: EditValues<T>;
    format: (value: T) => string | null | undefined;
    rich?: boolean;
  }) {
    const show = (value: T) => ({ text: format(value), rich });
    return {
      label,
      key: conflict.key,
      original: show(values.original),
      current: show(values.current),
      mine: show(values.mine),
      mineUnavailable: conflict.mineUnavailable
        ? conflict.field === "preModerationEnabledOverride"
          ? m.mapping_draft_conflict()
          : conflict.field === "surveyConfig" ||
              conflict.field === "surveyQuestion"
            ? m.project_survey_conflict_restricted()
            : m.mapping_draft_statement_refused()
        : undefined,
    };
  }
  switch (conflict.field) {
    case "conversationTitle":
      return present({
        label: m.conversation_settings_name(),
        values: conflict,
        format: (value) => value,
      });
    case "conversationBody":
    case "seedOpinion":
    case "item":
      return present<string | null | undefined>({
        label:
          conflict.field === "conversationBody"
            ? m.conversation_settings_description()
            : m.authoring_statement(),
        values: conflict,
        format: (value) => value,
        rich: true,
      });
    case "comparisonMethod":
      return present({
        label: m.draft_preview_method(),
        values: conflict,
        format: (value) => value && prioritizationMethodLabel(value),
      });
    case "votingPresentation":
      return present({
        label: m.published_mapping_presentation(),
        values: conflict,
        format: (value) =>
          value === "list"
            ? m.published_mapping_list()
            : m.published_mapping_one_at_a_time(),
      });
    case "preferredOpinionGroupCount":
      return present({
        label: m.conversation_settings_preferred_groups(),
        values: conflict,
        format: (count) =>
          count === null
            ? m.polis_controls_auto()
            : m.polis_controls_groups({ count }),
      });
    case "itemOrder":
      return present({
        label: `${m.authoring_seed_items()} · ${m.project_order_button()}`,
        values: conflict,
        format: (ids) =>
          ids
            .map(
              (id, i) =>
                `${formatExactAmount(i + 1)}. ${htmlToCountedText(itemLabels?.get(id) ?? "")}`,
            )
            .join("\n"),
      });
    case "participation":
      return present({
        label: m.project_create_authentication(),
        values: conflict,
        format: (value) =>
          value.participationModeSettingsSource === "conversation_override"
            ? projectParticipationModeLabel(value.participationMode)
            : m.pre_moderation_default(),
      });
    case "language":
      return present({
        label: m.project_create_languages(),
        values: conflict,
        format: (value) =>
          value.languageSettingsSource === "conversation_override"
            ? describeLanguage(value.multilingualSetting)
            : m.pre_moderation_default(),
      });
    case "languageChoice":
      return present({
        label: m.project_create_languages(),
        values: conflict,
        format: (value) =>
          value.source === "conversation_override"
            ? describeLanguage(value.setting)
            : m.pre_moderation_default(),
      });
    case "preModerationEnabledOverride":
      return present({
        label: m.pre_moderation_heading(),
        values: conflict,
        format: (value) =>
          value === undefined && conflict.mineUnavailable
            ? m.draft_preview_qv()
            : value == null
              ? m.pre_moderation_default()
              : value
                ? m.pre_moderation_on()
                : m.pre_moderation_off(),
      });
    case "conversationEmailUpdateEnabledOverride":
      return present({
        label: m.project_create_email_updates(),
        values: conflict,
        format: (value) =>
          value === null
            ? m.pre_moderation_default()
            : value
              ? m.project_create_email_ask()
              : m.project_create_email_off(),
      });
    case "surveyQuestion":
      return present({
        label: m.activity_survey_title(),
        values: conflict,
        format: describeQuestion,
      });
    case "surveyConfig":
      return present({
        label: m.activity_survey_title(),
        values: conflict,
        format: (value) =>
          value &&
          surveyDisplayOrder(value.questions)
            .map(describeQuestion)
            .join("\n\n"),
      });
    case "responseSetup":
      return present({
        label: m.draft_preview_format(),
        values: conflict,
        format: ({ responseFormat, seedGatheringResponses }) =>
          [
            ...responseFormat.map(
              (f) =>
                `${f.label}${f.required ? ` (${m.gathering_format_required()})` : ""} · ${m.gathering_format_max_characters({ limit: formatExactAmount(f.characterLimit) })}`,
            ),
            ...seedGatheringResponses.map((answers, index) => {
              const byField = new Map(
                answers.map((answer) => [answer.fieldId, answer.value]),
              );
              return [
                `${m.gathering_analysis_seed()} ${formatExactAmount(index + 1)}`,
                ...responseFormat.map((f) => {
                  const value = byField.get(f.fieldId);
                  return `${f.label}: ${value?.length ? value : m.editor_conflict_empty()}`;
                }),
              ].join("\n");
            }),
          ].join("\n\n"),
      });
    case "communityResultsVisibility":
      return present({
        label: visibilityQuestion(visibilityMethod),
        values: conflict,
        format: (value) =>
          value && visibilityLabel({ method: visibilityMethod, value }),
      });
    case "responseVisibility":
      return present({
        label: m.conversation_settings_visibility(),
        values: conflict,
        format: (value) =>
          value === "everyone"
            ? m.conversation_settings_everyone()
            : m.conversation_settings_facilitators(),
      });
    case "aiLabelingEnabled":
    case "allowParticipantStatements":
    case "allowOpposition":
    case "allowNewResponses":
    case "closeSourceOnPublish":
    case "isIndexed":
      return present({
        label: {
          aiLabelingEnabled: m.conversation_settings_ai_labels,
          allowParticipantStatements: m.conversation_settings_allow_opinions,
          allowOpposition: m.authoring_opposition,
          allowNewResponses: m.conversation_settings_allow_responses,
          closeSourceOnPublish: m.project_conversation_actions_close,
          isIndexed: m.conversation_settings_discovery,
        }[conflict.field](),
        values: conflict,
        format: toggle,
      });
  }
}
