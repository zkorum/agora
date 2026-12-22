import { replaceEqualDeep } from "@tanstack/svelte-query";
import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

import type { QvDraftResolution } from "#lib/api/qv-draft.js";
import type { DraftReview } from "$logic/agora/draft-edit-comparison.js";
import { reviewDraftSettings } from "$logic/agora/draft-edit-review.js";
import { withSharingDefault } from "$logic/agora/draft-settings-review.js";

type Resolution = Extract<QvDraftResolution, { kind: "draft" }>;
export type DraftSettingsSnapshot = Pick<
  Resolution,
  "settings" | "defaults" | "projectParticipationMode"
> & {
  draft: Pick<
    Resolution["draft"],
    "draftSlugId" | "projectSlugId" | "revision"
  >;
};
type Settings = Resolution["settings"];
export interface DraftSettingsEdit {
  baseline: DraftSettingsSnapshot;
  participation?: Settings["participation"];
  preferences: Partial<
    Pick<
      Settings,
      | "language"
      | "isIndexed"
      | "shareWhenClosed"
      | "conversationEmailUpdateEnabledOverride"
    >
  >;
  approval?: boolean | null;
  survey?: {
    submitted: Settings["surveyConfig"];
    // Draft rows can lack server IDs. These keys belong to this exact
    // submission, never to a separate read or a merged review.
    editorIds?: { question: string; options: string[] }[];
  };
}

export function reviewStagedSettings({
  kept,
  current,
}: {
  kept: DraftSettingsEdit | undefined;
  current: DraftSettingsSnapshot;
}): DraftReview<Partial<Settings>> {
  if (!kept) return { kind: "satisfied" };
  return reviewDraftSettings({
    original: kept.baseline,
    current,
    mine: {
      ...kept.preferences,
      participation: kept.participation,
      preModerationEnabledOverride: kept.approval,
      surveyConfig: kept.survey?.submitted,
    },
  });
}

// Rebase only after the facilitator has resolved the conflicts. Null means
// reset to the project default or remove the survey; omission means untouched.
export function stageReviewedSettings({
  baseline,
  changes,
}: {
  baseline: DraftSettingsSnapshot;
  changes: Partial<Settings>;
}): DraftSettingsEdit | undefined {
  if (!Object.keys(changes).length) return;
  const {
    participation,
    preModerationEnabledOverride: approval,
    surveyConfig,
    ...preferences
  } = changes;
  return {
    baseline,
    participation,
    preferences,
    approval,
    survey:
      surveyConfig === undefined ? undefined : { submitted: surveyConfig },
  };
}

export function draftSettingsConflict({
  baseline,
  current,
}: {
  baseline: DraftSettingsSnapshot;
  current: DraftSettingsSnapshot;
}) {
  if (baseline.draft.revision === current.draft.revision) return false;
  const expected = withSharingDefault(baseline.settings);
  return (
    replaceEqualDeep(expected, withSharingDefault(current.settings)) !==
    expected
  );
}
export const [getDraftSettingsEdits, setDraftSettingsEdits] =
  createContext<SvelteMap<string, DraftSettingsEdit>>();
export function provideDraftSettingsEdits() {
  const edits = new SvelteMap<string, DraftSettingsEdit>();
  setDraftSettingsEdits(edits);
  return edits;
}
