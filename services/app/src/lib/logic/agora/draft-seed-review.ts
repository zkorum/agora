import {
  normalizePrioritizationItemHtml,
  normalizeUserRichTextHtml,
} from "../../../../../shared/src/richTextHtml.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";
import {
  comparedBy,
  type Decisions,
  type DraftEdits,
} from "./draft-edit-comparison.js";

type Item = ReturnType<typeof Dto.draftSeedItemChange.parse>;
type Ranked = Pick<
  ReturnType<typeof Dto.qvDraftEditor.parse>,
  "draftSeedItemSlugIds"
> & {
  change: { seedItems: string[] };
};
interface ItemChanges {
  items?: Item[];
  itemOrder?: string[];
}
type Seed = ReturnType<
  typeof Dto.mappingDraftEditor.parse
>["seedOpinions"][number];
type Operation =
  | ({ kind: "seedOpinion" } & Seed)
  | { kind: "removeSeedOpinion"; draftSeedSlugId: string };

function reviewRows<Operation>({
  original,
  current,
  mine,
  retiredIds,
  decisions,
  field,
  idOf,
  contentOf,
}: DraftEdits<ReadonlyMap<string, string>, readonly Operation[]> & {
  decisions: Decisions;
  field: "seedOpinion" | "item";
  idOf: (op: Operation) => string;
  contentOf: (op: Operation) => string | undefined;
}) {
  const normalize =
    field === "item"
      ? normalizePrioritizationItemHtml
      : normalizeUserRichTextHtml;
  const seen = new Set<string>();
  const remaining: Operation[] = [];
  const unavailable = new Set<string>();
  for (const op of mine) {
    const id = idOf(op);
    if (seen.has(id)) {
      decisions.block("identity");
      break;
    }
    seen.add(id);
    const values = {
      original: original.get(id),
      current: current.get(id),
      mine: contentOf(op),
    };
    // A remove is already satisfied if absent. An upsert must never turn
    // an edit of a disappeared row into an insertion, or steal another ID.
    const mineUnavailable =
      values.mine === undefined
        ? undefined
        : retiredIds?.has(id) || (original.has(id) && !current.has(id))
          ? "removed"
          : !original.has(id) && current.has(id)
            ? "identity"
            : undefined;
    const comparison = comparedBy({
      ...values,
      normalize: (value) =>
        value === undefined ? undefined : normalize(value),
    });
    if (mineUnavailable && comparison.mine !== comparison.current)
      unavailable.add(id);
    if (
      decisions.keepMine({
        field,
        id,
        ...values,
        mineUnavailable,
        comparison,
      })
    )
      remaining.push(op);
  }
  return { remaining, unavailable };
}

export function reviewSeeds({
  original,
  current,
  mine,
  retiredIds,
  decisions,
}: DraftEdits<readonly Seed[], readonly Operation[]> & {
  decisions: Decisions;
}) {
  const rows = (seeds: readonly Seed[]) =>
    new Map(
      seeds.map(({ draftSeedSlugId, content }) => [draftSeedSlugId, content]),
    );
  const before = rows(original);
  const latest = rows(current);
  if (before.size !== original.length || latest.size !== current.length)
    decisions.block("identity");
  return reviewRows({
    original: before,
    current: latest,
    mine,
    retiredIds,
    decisions,
    field: "seedOpinion",
    idOf: (op) => op.draftSeedSlugId,
    contentOf: (op) => (op.kind === "seedOpinion" ? op.content : undefined),
  }).remaining;
}

function rankedRows(draft: Ranked) {
  const ids = draft.draftSeedItemSlugIds;
  const rows = new Map(
    ids.map((id, index) => [id, draft.change.seedItems[index]]),
  );
  if (rows.size === ids.length && ids.length === draft.change.seedItems.length)
    return rows;
}

/** Match the server's subset ordering: IDs not named by this editor keep
 * their current slots. Compare only surviving peers, not absolute indices. */
export function reviewRankedItems({
  original,
  current,
  mine,
  retiredIds,
  decisions,
}: DraftEdits<Ranked, ItemChanges> & { decisions: Decisions }): ItemChanges {
  const before = rankedRows(original);
  const latest = rankedRows(current);
  if (!before || !latest) {
    decisions.block("identity");
    return {};
  }
  const { remaining: items, unavailable } = reviewRows({
    original: before,
    current: latest,
    mine: mine.items ?? [],
    retiredIds,
    decisions,
    field: "item",
    idOf: (op) => op.draftSeedItemSlugId,
    contentOf: (op) => (op.kind === "save" ? op.content : undefined),
  });
  const changes: ItemChanges = items.length ? { items } : {};
  const order = mine.itemOrder;
  if (!order) return changes;
  const requested = new Set(order);
  const local = new Set(before.keys());
  for (const op of mine.items ?? []) {
    if (op.kind === "save") local.add(op.draftSeedItemSlugId);
    else local.delete(op.draftSeedItemSlugId);
  }
  if (requested.size !== order.length || order.some((id) => !local.has(id))) {
    decisions.block("identity");
    return {};
  }
  // A colliding addition is another editor's row, not ours to reposition.
  for (const id of unavailable) requested.delete(id);
  const after = new Set(latest.keys());
  for (const op of items) {
    if (op.kind === "save") after.add(op.draftSeedItemSlugId);
    else after.delete(op.draftSeedItemSlugId);
  }
  const peers = (id: string) => latest.has(id) && requested.has(id);
  const values = {
    original: [...before.keys()].filter(peers),
    current: [...latest.keys()].filter(peers),
    mine: order.filter(peers),
  };
  // After a lost reply an added ID can already be present. If both sides
  // agree on its slot, compare the other peers as usual. Otherwise its two
  // placements genuinely compete; the opening order had no such ID.
  const competingPlacement = values.mine.some(
    (id, index) => !before.has(id) && values.current[index] !== id,
  );
  const move = decisions.keepMine({
    field: "itemOrder",
    ...values,
    comparison: comparedBy({
      ...values,
      normalize: (ids) =>
        JSON.stringify(
          competingPlacement ? ids : ids.filter((id) => before.has(id)),
        ),
    }),
  });
  // An insertion can have a position without requesting a reorder of its
  // neighbours. Keep that position even if another editor reordered them.
  const chosen = (move ? values.mine : values.current).values();
  const desired = order
    .filter((id) => requested.has(id) && after.has(id))
    .map((id) => (peers(id) ? (chosen.next().value ?? id) : id));
  const existing = [...after].filter((id) => requested.has(id));
  if (desired.some((id, index) => existing[index] !== id))
    changes.itemOrder = desired;
  return changes;
}
