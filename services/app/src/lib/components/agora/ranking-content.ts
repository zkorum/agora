import type { ComparisonReport } from "#lib/api/comparison-report.js";

type RankingDisplay = NonNullable<
  ComparisonReport["frame"]
>["ranking"][number]["displayContent"];

// Match the comparison report's explicit null only for erased QV results.
// The ballot and pending translations don't carry this deletion signal.
export function qvResultDisplay(display: RankingDisplay | undefined) {
  return display?.status === "available" &&
    display.mode === "original" &&
    display.content.content === ""
    ? null
    : display;
}

export function rankingContent(display: RankingDisplay | undefined) {
  if (display === null) return null;
  if (display?.status !== "available") return undefined;
  return display.content.content;
}
