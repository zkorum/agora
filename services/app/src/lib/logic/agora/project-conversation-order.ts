interface Activity {
  id: string;
  linkedConversation?: { sourceId: string };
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
