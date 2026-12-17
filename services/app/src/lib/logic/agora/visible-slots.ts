/** Preserve the place of a row that disappeared during a live refresh.
 * Keep only identifiers, never a previous author or document. */
export function visibleSlots({
  current,
  previous,
  available = new Set(current),
}: {
  current: readonly string[];
  previous: readonly string[];
  available?: ReadonlySet<string>;
}) {
  const slots = [...current];
  previous.forEach((id, index) => {
    if (!available.has(id)) slots.splice(index, 0, id);
  });
  return slots;
}
