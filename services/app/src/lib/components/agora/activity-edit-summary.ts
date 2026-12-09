import { replaceEqualDeep } from "@tanstack/svelte-query";

import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type {
  ConversationEditorSettings,
  ConversationSettings,
} from "$logic/agora/conversation-settings.js";
import {
  type RankingConfig,
  type RankingSourceChoice,
  rankingSourceIdentity,
  rankingSourceKey,
  rawRankingConfig,
} from "$logic/agora/plural-voting.js";
import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
import { displayLanguages } from "$logic/shared/display-language.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";

import type { AuthoringContent } from "./conversation-authoring.js";
import {
  type ChangeSummaryRow,
  type Edit,
  reviewFields,
  valueRow,
} from "./edit-review.js";
import {
  projectEmailUpdatesLabels,
  projectParticipationModeLabel,
} from "./project-presentation.js";

function onOff(value: boolean) {
  return value
    ? m.project_create_dynamic_translation_on()
    : m.project_create_dynamic_translation_off();
}

function shortList(values: readonly string[]) {
  const first = new Intl.ListFormat(getLocale()).format(values.slice(0, 2));
  return values.length > 2
    ? `${first} (+${formatExactAmount(values.length - 2)})`
    : first;
}

/** Match by stable identity. A replacement, an edit and a change of order
 * should read differently even when the size of the list stays the same. */
function collectionRows<T>({
  previous,
  next,
  label,
  id,
  name,
  editedName,
}: Edit<readonly T[]> & {
  label: () => string;
  id: (item: T) => string;
  name: (item: T) => string;
  editedName?: (edit: Edit<T>) => string;
}): ChangeSummaryRow[] {
  const prior = new Map(previous.map((item) => [id(item), item]));
  const nextIds = new Set(next.map(id));
  const added = next.filter((item) => !prior.has(id(item)));
  const removed = previous.filter((item) => !nextIds.has(id(item)));
  const kept = next.filter((item) => prior.has(id(item)));
  const edited = kept.flatMap((item) => {
    const before = prior.get(id(item));
    if (before === undefined || replaceEqualDeep(before, item) === before)
      return [];
    return [
      editedName ? editedName({ previous: before, next: item }) : name(item),
    ];
  });
  const changes = [];
  for (const [items, message] of [
    [added.map(name), m.activity_edit_added],
    [edited, m.activity_edit_updated],
    [removed.map(name), m.activity_edit_removed],
  ] as const) {
    if (items.length) changes.push(message({ items: shortList(items) }));
  }
  const priorOrder = previous.map(id).filter((key) => nextIds.has(key));
  if (kept.some((item, index) => id(item) !== priorOrder[index]))
    changes.push(m.activity_edit_reordered());
  return changes.length
    ? [{ label: label(), detail: changes.join(" · ") }]
    : [];
}

interface SourceContext {
  sourceChoices: readonly RankingSourceChoice[];
}

export function rankingEditSummary({
  previous = rawRankingConfig(),
  next = rawRankingConfig(),
  sourceChoices,
}: Edit<RankingConfig | undefined> & SourceContext): ChangeSummaryRow[] {
  const titles = new Map(
    sourceChoices
      .filter(({ title }) => title)
      .map(({ source, title }) => [rankingSourceKey(source), title]),
  );
  return reviewFields<RankingConfig>({
    previous,
    next,
    fields: {
      enabled: valueRow({ label: m.plural_voting, display: onOff }),
      options: (edit) =>
        collectionRows({
          ...edit,
          label: m.activity_edit_rankings,
          id: (option) => option.id,
          name: (option) => option.label,
          editedName: ({ previous: before, next: after }) => {
            const label =
              before.label === after.label
                ? after.label
                : `${before.label} → ${after.label}`;
            const sources = collectionRows({
              previous: before.sources,
              next: after.sources,
              label: m.plural_sources,
              id: rankingSourceIdentity,
              name: (source) =>
                titles.get(rankingSourceKey(source)) ??
                m.plural_source_unavailable(),
            }).at(0);
            return sources?.detail
              ? `${label} (${sources.label} · ${sources.detail})`
              : label;
          },
        }),
      defaultOptionId: ({ next: id }) => [
        {
          label: m.plural_default(),
          detail:
            next.options.find((option) => option.id === id)?.label ??
            m.plural_raw(),
        },
      ],
    },
  });
}

type Participation = ConversationEditorSettings["participation"];
function participationRows({
  previous,
  next,
  sourceChoices,
}: Edit<Participation> & SourceContext): ChangeSummaryRow[] {
  // The activity type is immutable. Narrow both records before comparing the
  // schema-derived fields for that type; a new variant needs its own review.
  switch (next.kind) {
    case "polis":
      if (previous.kind !== next.kind) break;
      return reviewFields<typeof next>({
        previous,
        next,
        fields: {
          kind: immutableActivityType,
          display: valueRow({
            label: m.draft_preview_display,
            display: (value) =>
              value === "feed"
                ? m.draft_preview_feed()
                : m.draft_preview_deck(),
          }),
          allowNewOpinions: valueRow({
            label: m.conversation_settings_allow_opinions,
            display: onOff,
          }),
        },
      });
    case "prioritizing":
      if (previous.kind !== next.kind) break;
      return reviewFields<typeof next>({
        previous,
        next,
        fields: {
          kind: immutableActivityType,
          method: valueRow({
            label: m.draft_preview_method,
            display: (value) => value && prioritizationMethodLabel(value),
          }),
          allowParticipantStatements: valueRow({
            label: m.conversation_settings_allow_opinions,
            display: onOff,
          }),
          allowOpposition: valueRow({
            label: m.authoring_opposition,
            display: onOff,
          }),
          rankingConfig: (edit) =>
            rankingEditSummary({ ...edit, sourceChoices }),
        },
      });
    case "gathering":
      if (previous.kind !== next.kind) break;
      return reviewFields<typeof next>({
        previous,
        next,
        fields: {
          kind: immutableActivityType,
          gatheringMode: valueRow({
            label: m.authoring_gather_format,
            display: (mode) =>
              mode === "amend" ? m.gather_amend() : m.authoring_gather_new(),
          }),
          allowNewResponses: valueRow({
            label: m.conversation_settings_allow_responses,
            display: onOff,
          }),
          responseVisibility: valueRow({
            label: m.conversation_settings_visibility,
            display: (value) =>
              value === "everyone"
                ? m.conversation_settings_everyone()
                : m.conversation_settings_facilitators(),
          }),
        },
      });
    default:
      next satisfies never;
  }
  return immutableActivityType();
}

function immutableActivityType(): never {
  throw new Error("Cannot change an activity’s type");
}

function settingsRows({
  previous = {},
  next = {},
}: Edit<ConversationSettings | undefined>): ChangeSummaryRow[] {
  const inherited = m.conversation_settings_defaults();
  return reviewFields<ConversationSettings>({
    previous,
    next,
    fields: {
      authentication: valueRow({
        label: m.project_create_authentication,
        display: (value) =>
          value ? projectParticipationModeLabel(value) : inherited,
      }),
      emailUpdates: valueRow({
        label: m.project_create_email_updates,
        display: (value) =>
          value ? projectEmailUpdatesLabels()[value] : inherited,
      }),
      isIndexed: valueRow({
        label: m.conversation_settings_listed,
        display: (value) => onOff(value ?? true),
      }),
      aiLabelingEnabled: valueRow({
        label: m.conversation_settings_ai_labels,
        display: (value) => onOff(value ?? true),
      }),
      preferredOpinionGroupCount: valueRow({
        label: m.conversation_settings_preferred_groups,
        display: (value) =>
          value ? formatExactAmount(value) : m.project_create_auto(),
      }),
      defaultResultInputMode: valueRow({
        label: m.result_inputs_title,
        display: (value) =>
          value === "live" ? m.result_inputs_live() : m.result_inputs_closing(),
      }),
      languageSettings: ({ previous: before, next: after }) =>
        reviewFields<
          Partial<NonNullable<ConversationSettings["languageSettings"]>>
        >({
          previous: before ?? {},
          next: after ?? {},
          fields: {
            targetLanguageCodes: valueRow({
              label: m.project_create_additional_languages,
              display: (codes) =>
                codes
                  ? shortList(
                      codes.map((code) => displayLanguages[code].label),
                    ) || m.conversation_settings_no_languages()
                  : inherited,
            }),
            dynamicTranslationEnabled: valueRow({
              label: m.project_create_dynamic_translation,
              display: (value) =>
                value === undefined ? inherited : onOff(value),
            }),
          },
        }),
      activitySurvey: ({ previous: before, next: after }) =>
        reviewFields<NonNullable<ConversationSettings["activitySurvey"]>>({
          previous: before ?? { questions: [] },
          next: after ?? { questions: [] },
          fields: {
            questions: (edit) =>
              collectionRows({
                ...edit,
                label: m.activity_survey_title,
                id: (question) => question.id,
                name: (question) => question.prompt,
              }),
          },
        }),
    },
  });
}

export type ActivityEdit = Edit<ConversationEditorSettings> &
  (
    | { previousContent: AuthoringContent; nextContent: AuthoringContent }
    | { previousContent?: never; nextContent?: never }
  );

export function activityEditSummary({
  previous,
  next,
  previousContent,
  nextContent,
  sourceChoices,
}: ActivityEdit & SourceContext): ChangeSummaryRow[] {
  const rows = reviewFields<ConversationEditorSettings>({
    previous,
    next,
    fields: {
      title: valueRow({
        label: m.conversation_settings_name,
        display: (value) => value,
      }),
      description: valueRow({
        label: m.conversation_settings_description,
        display: (value) => value || m.authoring_no_description(),
      }),
      settings: settingsRows,
      participation: (edit) => participationRows({ ...edit, sourceChoices }),
      linkedConversation: ({ next: link }) => [
        {
          label: m.linked_conversation_project_label(),
          detail: link ? undefined : m.linked_conversation_project_none(),
        },
      ],
    },
  });
  if (previousContent) {
    const prioritizing = next.participation.kind === "prioritizing";
    rows.push(
      ...reviewFields<AuthoringContent>({
        previous: previousContent,
        next: nextContent,
        fields: {
          statements: (edit) =>
            collectionRows({
              ...edit,
              label: prioritizing
                ? m.authoring_seed_items
                : m.authoring_seed_opinions,
              id: (row) => row.id,
              name: (row) =>
                prioritizing
                  ? prioritizationItemText(row.content)
                  : row.content,
            }),
          format: (edit) =>
            collectionRows({
              ...edit,
              label: m.draft_preview_format,
              id: (row) => row.fieldId,
              name: (row) => row.label,
            }),
          responses: (edit) =>
            collectionRows({
              ...edit,
              label: m.authoring_responses,
              id: (row) => row.id,
              name: (row) =>
                row.answers.find(({ value }) => value.trim())?.value ??
                m.gathering_analysis_no_answers(),
            }),
        },
      }),
    );
  }
  return rows;
}
