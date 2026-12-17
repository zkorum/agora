import type { DraftReview } from "./draft-edit-comparison.js";

/** Both reviews must use the same authorized read. A satisfied side is
 * omitted, never sent as an empty replacement or a second write. */
export function combineDraftReviews<Setup, Settings>({
  setup,
  settings,
}: {
  setup: DraftReview<Setup>;
  settings: DraftReview<Settings>;
}): DraftReview<{ change?: Setup; settings?: Settings }> {
  if (setup.kind === "blocked") return setup;
  if (settings.kind === "blocked") return settings;
  if (setup.kind === "conflict" || settings.kind === "conflict") {
    const conflicts = [
      ...(setup.kind === "conflict" ? setup.conflicts : []),
      ...(settings.kind === "conflict" ? settings.conflicts : []),
    ];
    if (new Set(conflicts.map(({ key }) => key)).size !== conflicts.length)
      return { kind: "blocked", reason: "unsupported" };
    return {
      kind: "conflict",
      conflicts,
      resolve: (choices) =>
        combineDraftReviews({
          setup: setup.kind === "conflict" ? setup.resolve(choices) : setup,
          settings:
            settings.kind === "conflict" ? settings.resolve(choices) : settings,
        }),
    };
  }
  if (setup.kind === "satisfied")
    return settings.kind === "satisfied"
      ? { kind: "satisfied" }
      : {
          kind: "ready",
          expectedRevision: settings.expectedRevision,
          changes: { settings: settings.changes },
        };
  if (
    settings.kind === "ready" &&
    settings.expectedRevision !== setup.expectedRevision
  )
    return { kind: "blocked", reason: "scope" };
  return {
    kind: "ready",
    expectedRevision: setup.expectedRevision,
    changes: {
      change: setup.changes,
      ...(settings.kind === "ready" && { settings: settings.changes }),
    },
  };
}
