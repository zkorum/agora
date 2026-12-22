import type { ParticipationSettings as Settings } from "#lib/api/published-mapping-setup.js";
import * as m from "#lib/paraglide/messages.js";
import { draftFields } from "$logic/agora/draft-edit-comparison.js";
import {
  languageKey,
  participationKey,
  withSharingDefault,
} from "$logic/agora/draft-settings-review.js";
import type { PublishedReview } from "$logic/agora/published-activity-review.js";
import type { EditChoice } from "$logic/shared/compare-edit.js";

import { publishedEmailIssue } from "./conversation-preferences.js";
import type { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";
import { publishedSettingsDecisions } from "./published-settings-decisions.js";

type Draft = NonNullable<
  ReturnType<typeof getPublishedPreviewSettings>["participation"]["current"]
>;

export function override(choice: Settings["choice"]) {
  return choice.participationModeSettingsSource === "conversation_override"
    ? choice.participationMode
    : undefined;
}

export function changedParticipation(edit: Draft) {
  return edit.preferences ||
    edit.preModeration ||
    override(edit.choice) !== override(edit.expected)
    ? edit
    : undefined;
}

export function changeParticipationApproval({
  edit,
  saved,
  value,
}: {
  edit: Draft | undefined;
  saved: Settings;
  value: boolean | null;
}) {
  if (!saved.preModeration || saved.isLocked) return edit;
  const expected = edit?.preModeration
    ? edit.preModeration.expected
    : saved.preModeration.override;
  return changedParticipation({
    expected: edit?.expected ?? saved.choice,
    preferences: edit?.preferences,
    choice: edit?.choice ?? saved.choice,
    preModeration:
      value === expected ? undefined : { expected, override: value },
  });
}

export function reviewParticipation({
  draft,
  current,
  update,
  choices,
}: {
  draft: Draft;
  current: Settings;
  update: (next: Draft | undefined) => void;
  choices?: ReadonlyMap<string, EditChoice>;
}): PublishedReview {
  if (current.isLocked || (draft.preModeration && !current.preModeration))
    return { kind: "blocked", message: m.participation_settings_locked() };
  const { keepMine, summary, conflicts } = publishedSettingsDecisions({
    choices,
    undo({ field }) {
      const next = { ...draft };
      if (field === "participation") next.choice = draft.expected;
      else if (field === "preModerationEnabledOverride")
        next.preModeration = undefined;
      else if (
        draft.preferences &&
        (field === "language" ||
          field === "isIndexed" ||
          field === "shareWhenClosed" ||
          field === "conversationEmailUpdateEnabledOverride")
      ) {
        const { [field]: _removed, ...changes } = draft.preferences.changes;
        next.preferences = Object.keys(changes).length
          ? { ...draft.preferences, changes }
          : undefined;
      }
      update(changedParticipation(next));
    },
  });
  const field = draftFields({
    original: {
      ...withSharingDefault(draft.preferences?.expected ?? current.preferences),
      participation: draft.expected,
      preModerationEnabledOverride: draft.preModeration?.expected,
    },
    current: {
      ...withSharingDefault(current.preferences),
      participation: current.choice,
      preModerationEnabledOverride: current.preModeration?.override,
    },
    mine: {
      ...draft.preferences?.changes,
      participation: draft.choice,
      preModerationEnabledOverride: draft.preModeration?.override,
    },
  });
  const choice = keepMine(
    field({ field: "participation", normalize: participationKey }),
  )
    ? draft.choice
    : current.choice;
  const preModeration =
    keepMine(field("preModerationEnabledOverride")) &&
    draft.preModeration &&
    current.preModeration
      ? {
          expected: current.preModeration.override,
          override: draft.preModeration.override,
        }
      : undefined;
  const changes: Partial<Settings["preferences"]> = {};
  const proposed = draft.preferences?.changes;
  if (keepMine(field({ field: "language", normalize: languageKey })))
    changes.language = proposed?.language;
  if (keepMine(field("isIndexed"))) changes.isIndexed = proposed?.isIndexed;
  if (keepMine(field("shareWhenClosed")))
    changes.shareWhenClosed = proposed?.shareWhenClosed;
  if (keepMine(field("conversationEmailUpdateEnabledOverride"))) {
    if (!current.defaults.canConfigureEmailUpdates)
      return { kind: "blocked", message: m.email_unavailable() };
    changes.conversationEmailUpdateEnabledOverride =
      proposed?.conversationEmailUpdateEnabledOverride;
  }
  if (conflicts.length)
    return {
      kind: "conflict",
      conflicts,
      resolve: (choices) =>
        reviewParticipation({ draft, current, update, choices }),
    };
  if (!summary.length) return { kind: "satisfied" };
  const message = publishedEmailIssue({ current, choice, changes });
  if (message) return { kind: "blocked", message };
  return {
    kind: "ready",
    summary,
    change: {
      participation: {
        expected: current.choice,
        choice,
        preModeration,
        preferences: Object.keys(changes).length
          ? { expected: current.preferences, changes }
          : undefined,
      },
    },
  };
}
