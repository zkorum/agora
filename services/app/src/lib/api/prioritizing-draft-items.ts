import type { PostApiV1ConversationDraftQvSaveData } from "./generated/types.gen.js";

type Change = PostApiV1ConversationDraftQvSaveData["body"]["change"];
interface Item {
  id: string;
  content: string;
}

export function prioritizingDraftItems({
  change,
  draftSeedItemSlugIds,
}: {
  change: { seedItems: string[] };
  draftSeedItemSlugIds: string[];
}): Item[] {
  return draftSeedItemSlugIds.flatMap((id, index) => {
    const content = change.seedItems.at(index);
    return content === undefined ? [] : [{ id, content }];
  });
}

export function changedDraftItems({
  before,
  after,
}: {
  before: readonly Item[];
  after: readonly Item[];
}): Pick<Change, "items" | "itemOrder"> {
  const items: NonNullable<Change["items"]> = [];
  const old = new Map(before.map((item) => [item.id, item.content]));
  const next = new Set(after.map(({ id }) => id));
  const defaultOrder = before.map(({ id }) => id).filter((id) => next.has(id));
  for (const { id } of before) {
    if (!next.has(id)) items.push({ kind: "remove", draftSeedItemSlugId: id });
  }
  for (const { id, content } of after) {
    if (!old.has(id)) defaultOrder.push(id);
    if (old.get(id) !== content)
      items.push({ kind: "save", draftSeedItemSlugId: id, content });
  }
  const itemOrder = after.map(({ id }) => id);
  return {
    ...(items.length ? { items } : {}),
    ...(itemOrder.some((id, index) => id !== defaultOrder[index])
      ? { itemOrder }
      : {}),
  };
}
