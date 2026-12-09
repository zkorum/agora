import { z } from "zod";

export const projectConversationOrderSchema = z.strictObject({
  revision: z.int().nonnegative(),
  ids: z
    .array(z.uuid())
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Duplicate activity in project order",
    ),
});
export type ProjectConversationOrder = z.infer<
  typeof projectConversationOrderSchema
>;

interface Activity {
  id: string;
  linkedConversation?: { sourceId: string };
}

export function validProjectConversationOrder({
  ids,
  sources,
}: {
  ids: readonly string[];
  sources: readonly Activity[];
}): boolean {
  if (ids.length !== sources.length) return false;
  const members = new Set(sources.map(({ id }) => id));
  return (
    ids.every((id) => members.delete(id)) &&
    !conversationOrderViolation({ ids, sources })
  );
}

/** Callers check membership separately; a missing historical source has no position. */
export function conversationOrderViolation({
  ids,
  sources,
}: {
  ids: readonly string[];
  sources: readonly Activity[];
}) {
  const positions = new Map(ids.map((id, index) => [id, index]));
  for (const { id, linkedConversation } of sources) {
    if (!linkedConversation) continue;
    const position = positions.get(id);
    const sourcePosition = positions.get(linkedConversation.sourceId);
    if (
      position !== undefined &&
      sourcePosition !== undefined &&
      position <= sourcePosition
    )
      return { id, sourceId: linkedConversation.sourceId };
  }
  return undefined;
}

/** Keep the old display order, postponing only rows waiting for a later source. */
export function initialConversationOrder(
  sources: readonly Activity[],
): ProjectConversationOrder {
  const ids: string[] = [];
  const present = new Set(sources.map((row) => row.id));
  const placed = new Set<string>();
  const waiting = new Map<string, string[]>();
  for (const { id, linkedConversation } of sources) {
    const sourceId = linkedConversation?.sourceId;
    if (sourceId && present.has(sourceId) && !placed.has(sourceId)) {
      const children = waiting.get(sourceId);
      if (children) children.push(id);
      else waiting.set(sourceId, [id]);
      continue;
    }
    const ready = [id];
    for (const next of ready) {
      placed.add(next);
      ids.push(next);
      for (const child of waiting.get(next) ?? []) ready.push(child);
    }
  }
  if (ids.length !== sources.length)
    throw new Error("Cycle in project activity links");
  return { ids, revision: 0 };
}

export function orderAfterLink({
  order,
  id,
  sourceId,
  previousSourceId,
  sources,
}: {
  order: ProjectConversationOrder;
  id: string;
  sourceId: string | undefined;
  previousSourceId: string | undefined;
  sources: readonly Activity[];
}): ProjectConversationOrder {
  if (sourceId === previousSourceId) return order;
  const revision = order.revision + 1;
  const { ids } = order;
  const sourceIndex = sourceId === undefined ? -1 : ids.indexOf(sourceId);
  if (!sourceId || ids.indexOf(id) > sourceIndex) return { ids, revision };

  const parentById = new Map(
    sources.map((row) => [row.id, row.linkedConversation?.sourceId]),
  );
  const displaced = new Set([id]);
  const reordered: string[] = [];
  for (const current of ids.slice(0, sourceIndex)) {
    const parent = parentById.get(current);
    if (current === id || (parent !== undefined && displaced.has(parent))) {
      displaced.add(current);
    } else reordered.push(current);
  }
  return {
    ids: [...reordered, sourceId, ...displaced, ...ids.slice(sourceIndex + 1)],
    revision,
  };
}
