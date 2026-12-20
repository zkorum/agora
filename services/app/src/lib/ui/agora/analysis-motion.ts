import { flip } from "svelte/animate";
import { prefersReducedMotion } from "svelte/motion";
import { fade } from "svelte/transition";

export function reorderResult(
  node: Element,
  positions: { from: DOMRect; to: DOMRect },
  enabled = true,
) {
  if (!enabled || prefersReducedMotion.current) return { duration: 0 };
  // Filtering a long list can bring a distant match into view in one update.
  const { from, to } = positions;
  if (to.bottom <= 0 || to.top >= window.innerHeight) return { duration: 0 };
  if (from.bottom <= 0 || from.top >= window.innerHeight)
    return revealResult(node);
  return flip(node, positions, { duration: 300 });
}

export function revealResult(node: Element, enabled = true) {
  return !enabled || prefersReducedMotion.current
    ? { duration: 0 }
    : fade(node, { duration: 180 });
}
