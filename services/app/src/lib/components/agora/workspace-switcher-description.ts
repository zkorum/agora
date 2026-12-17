import { formatExactAmount } from "$logic/shared/format-amount.js";

// Keep the number sign before the position in RTL and isolate independently
// authored organization names from the surrounding punctuation.
export function workspaceSwitcherDescription({
  index,
  details,
}: {
  index: number;
  details: readonly string[];
}) {
  return [
    `\u2066#${formatExactAmount(index + 1)}\u2069`,
    ...details.map((detail) => `\u2068${detail}\u2069`),
  ].join(" · ");
}
