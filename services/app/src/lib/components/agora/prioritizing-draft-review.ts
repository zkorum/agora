import type { ComparisonDraftChange } from "#lib/api/comparison-draft.js";
import type { PrioritizingDraft } from "#lib/api/prioritizing-draft.js";
import {
  changedDraftItems,
  prioritizingDraftItems,
} from "#lib/api/prioritizing-draft-items.js";
import type { QvDraftChange } from "#lib/api/qv-draft.js";
import type { DraftReview } from "$logic/agora/draft-edit-comparison.js";
import {
  draftMethod,
  qvDraftVisibility,
  reviewPrioritizingDraft,
} from "$logic/agora/draft-edit-review.js";
import type { DraftSettingsEdit } from "$state/agora/draft-settings.js";
import type {
  PrioritizingDraftEdit,
  PrioritizingDraftPatch,
} from "$state/agora/prioritizing-draft-edits.svelte.js";

import { normalizeRichTextInput } from "../../../../../shared/src/richText.js";
import { DEFAULT_QV_CONFIG } from "../../../../../shared/src/utils/qv.js";

type Draft = PrioritizingDraftEdit["original"];
type Items = ReturnType<typeof prioritizingDraftItems>;
export type PrioritizingDraftChange = ComparisonDraftChange | QvDraftChange;

// QV has no approval field. Use the inherited baseline for a future comparison
// even if the first Settings edit happened before the method was selected.
export function prioritizingSettingsBaseline(current: PrioritizingDraft) {
  if (!("allowOpposition" in current.draft.change)) return current;
  return {
    ...current,
    settings: { ...current.settings, preModerationEnabledOverride: null },
  };
}

export function qvSettings(kept: DraftSettingsEdit | undefined) {
  if (kept?.approval === undefined) return kept;
  const { approval: _approval, ...shared } = kept;
  return shared.participation ||
    shared.survey ||
    Object.keys(shared.preferences).length
    ? shared
    : undefined;
}

export function draftParticipation({
  change,
  patch,
}: {
  change: Draft["change"] | undefined;
  patch: PrioritizingDraftPatch | undefined;
}) {
  const method = patch?.method ?? (change && draftMethod(change));
  return {
    kind: "prioritizing" as const,
    method,
    allowParticipantStatements:
      method !== "qv" &&
      (patch?.allowParticipantStatements ??
        (change && "allowParticipantStatements" in change
          ? change.allowParticipantStatements
          : false)),
    allowOpposition:
      method === "qv" &&
      (patch?.allowOpposition ??
        (change && "allowOpposition" in change
          ? change.allowOpposition
          : DEFAULT_QV_CONFIG.allowOpposition)),
  };
}

/** Rebuild the editor from the reviewed snapshot, never the stale full list.
 * The server reorders only named rows, leaving concurrent additions in place. */
function stagedItems({
  draft,
  change,
}: {
  draft: Draft;
  change: PrioritizingDraftChange;
}): Items {
  const rows = new Map(
    prioritizingDraftItems(draft).map((item) => [item.id, item]),
  );
  for (const item of change.items ?? []) {
    const id = item.draftSeedItemSlugId;
    if (item.kind === "remove") rows.delete(id);
    else rows.set(id, { id, content: item.content });
  }
  const order = new Set(change.itemOrder);
  const selected = order.values();
  return [...rows.values()].map((item) => {
    if (!order.has(item.id)) return item;
    const next = selected.next();
    return next.done ? item : (rows.get(next.value) ?? item);
  });
}

function prioritizingChanges({
  original,
  fields,
}: {
  original: Draft;
  fields: PrioritizingDraftPatch;
}) {
  const changes: Pick<
    QvDraftChange,
    "conversationTitle" | "conversationBody" | "items" | "itemOrder"
  > = fields.statements
    ? changedDraftItems({
        before: prioritizingDraftItems(original),
        after: fields.statements,
      })
    : {};
  if (
    fields.title !== undefined &&
    fields.title !== original.change.conversationTitle
  )
    changes.conversationTitle = fields.title.trim();
  if (
    fields.descriptionHtml !== undefined &&
    fields.descriptionHtml !== (original.change.conversationBody ?? "")
  ) {
    const description = normalizeRichTextInput({
      html: fields.descriptionHtml,
      mode: "conversation",
    });
    if (!description.success) return;
    changes.conversationBody = description.content.plainText
      ? description.content.html
      : null;
  }
  return changes;
}

export function reviewPrioritizingEdit({
  edit: { original, patch },
  current,
}: {
  edit: PrioritizingDraftEdit;
  current: { draft: Draft };
}): DraftReview<PrioritizingDraftChange> {
  const changes = prioritizingChanges({ original, fields: patch });
  if (!changes) return { kind: "blocked", reason: "unsupported" };
  const saved = draftMethod(original.change);
  const method = patch.method ?? saved;
  const visibility =
    patch.communityResultsVisibility ===
    original.change.communityResultsVisibility
      ? undefined
      : patch.communityResultsVisibility;
  return reviewPrioritizingDraft({
    original: { draft: original },
    current,
    mine:
      method === "qv"
        ? {
            ...changes,
            communityResultsVisibility:
              visibility && qvDraftVisibility(visibility),
            switchTo: saved !== "qv" ? "qv" : undefined,
            allowOpposition: patch.allowOpposition,
          }
        : {
            ...changes,
            communityResultsVisibility: visibility,
            ...(saved === "qv"
              ? { switchTo: method }
              : { comparisonMethod: method }),
            allowParticipantStatements: patch.allowParticipantStatements,
          },
  });
}

export function rebasePrioritizing({
  current: { draft },
  change,
}: {
  current: { draft: Draft };
  change: PrioritizingDraftChange;
}): PrioritizingDraftEdit {
  return {
    original: draft,
    patch: {
      title: change.conversationTitle,
      communityResultsVisibility: change.communityResultsVisibility,
      descriptionHtml:
        change.conversationBody === null ? "" : change.conversationBody,
      statements:
        change.items || change.itemOrder
          ? stagedItems({ draft, change })
          : undefined,
      method:
        change.switchTo ??
        ("comparisonMethod" in change ? change.comparisonMethod : undefined),
      allowParticipantStatements:
        "allowParticipantStatements" in change
          ? change.allowParticipantStatements
          : undefined,
      allowOpposition:
        "allowOpposition" in change ? change.allowOpposition : undefined,
    },
  };
}
