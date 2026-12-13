import type { ComparisonDraftChange } from "#lib/api/comparison-draft.js";
import {
  changedDraftItems,
  prioritizingDraftItems,
} from "#lib/api/prioritizing-draft-items.js";
import type { QvDraftChange } from "#lib/api/qv-draft.js";
import type { DraftReview } from "$logic/agora/draft-edit-comparison.js";
import {
  reviewComparisonDraft,
  reviewQvDraft,
} from "$logic/agora/draft-edit-review.js";
import type { ComparisonDraftEdit } from "$state/agora/comparison-draft-edits.svelte.js";
import type { QvDraftEdit } from "$state/agora/qv-draft-edits.js";

import { normalizeRichTextInput } from "../../../../../shared/src/richText.js";

type Draft = ComparisonDraftEdit["original"] | QvDraftEdit["original"];
type Items = ReturnType<typeof prioritizingDraftItems>;

/** Rebuild the editor from the reviewed snapshot, never the stale full list.
 * The server reorders only named rows, leaving concurrent additions in place. */
function stagedItems({
  draft,
  change,
}: {
  draft: Draft;
  change: ComparisonDraftChange | QvDraftChange;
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
  fields: { title?: string; descriptionHtml?: string; statements?: Items };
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

export function reviewComparisonEdit({
  edit: { original, patch },
  current,
}: {
  edit: ComparisonDraftEdit;
  current: { draft: ComparisonDraftEdit["original"] };
}): DraftReview<ComparisonDraftChange> {
  const changes = prioritizingChanges({ original, fields: patch });
  if (!changes) return { kind: "blocked", reason: "unsupported" };
  return reviewComparisonDraft({
    original: { draft: original },
    current,
    mine: {
      ...changes,
      comparisonMethod: patch.method,
      allowParticipantStatements: patch.allowParticipantStatements,
    },
  });
}

export function reviewQvEdit({
  edit: { original, fields },
  current,
}: {
  edit: QvDraftEdit;
  current: { draft: QvDraftEdit["original"] };
}): DraftReview<QvDraftChange> {
  const changes = prioritizingChanges({ original, fields });
  if (!changes) return { kind: "blocked", reason: "unsupported" };
  return reviewQvDraft({
    original: { draft: original },
    current,
    mine: { ...changes, allowOpposition: fields.allowOpposition },
  });
}

export function rebaseComparison({
  current: { draft },
  change,
}: {
  current: { draft: ComparisonDraftEdit["original"] };
  change: ComparisonDraftChange;
}): ComparisonDraftEdit {
  return {
    original: draft,
    patch: {
      title: change.conversationTitle,
      descriptionHtml:
        change.conversationBody === null ? "" : change.conversationBody,
      statements:
        change.items || change.itemOrder
          ? stagedItems({ draft, change })
          : undefined,
      method: change.comparisonMethod,
      allowParticipantStatements: change.allowParticipantStatements,
    },
  };
}

export function rebaseQv({
  current: { draft },
  change,
}: {
  current: { draft: QvDraftEdit["original"] };
  change: QvDraftChange;
}): QvDraftEdit {
  return {
    original: draft,
    fields: {
      title: change.conversationTitle ?? draft.change.conversationTitle,
      descriptionHtml:
        change.conversationBody === null
          ? ""
          : (change.conversationBody ?? draft.change.conversationBody ?? ""),
      allowOpposition: change.allowOpposition ?? draft.change.allowOpposition,
      statements: stagedItems({ draft, change }),
    },
  };
}
