import type { SurveyImpact } from "../../../../../shared/src/surveyChoice.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";
import type { EditChoice, EditValues } from "../shared/compare-edit.js";

type Save = ReturnType<typeof Dto.savePublishedActivity.parse>;
export type PublishedChange = Pick<Save, "setup" | "participation" | "survey">;
export type PublishedMethod = Save["method"];

export function removesPublishedStatements({ setup }: PublishedChange) {
  if (!setup) return false;
  if ("seedOpinionChanges" in setup && setup.seedOpinionChanges)
    return setup.seedOpinionChanges.some(({ action }) => action === "delete");
  if ("changes" in setup && setup.changes)
    return setup.changes.some(({ action }) => action === "remove");
  if ("itemSet" in setup && setup.itemSet)
    return setup.itemSet.changes.some(({ action }) => action === "delete");
  return false;
}

export interface PublishedSummary {
  key: string;
  section?: PublishedContributor["section"];
  label: string;
  before: string;
  after: string;
  undo: () => void;
}

export interface PublishedConflict extends EditValues<string> {
  key: string;
  label: string;
  mineUnavailable?: string;
}

export type PublishedReview =
  | { kind: "satisfied" }
  | { kind: "blocked"; message: string }
  | {
      kind: "ready";
      change: PublishedChange;
      surveyImpact?: SurveyImpact & { affectsVotes: boolean };
      summary: readonly PublishedSummary[];
    }
  | {
      kind: "conflict";
      conflicts: readonly PublishedConflict[];
      resolve: (choices: ReadonlyMap<string, EditChoice>) => PublishedReview;
    };

export interface PublishedContributor {
  section:
    "setup" | "participation" | "survey" | "visibility" | "resultPreference";
  method: () => PublishedMethod;
  dirty: () => boolean;
  disabled: () => boolean;
  discard: () => void;
  review: () => Promise<PublishedReview>;
  saved: () => void | Promise<void>;
}

interface SectionReview {
  section: PublishedContributor["section"];
  review: PublishedReview;
}

/** Contributors compare their own typed snapshots with compareEdit. Only
 * display values cross section boundaries; never compare localized strings. */
export function combinePublishedReviews(
  sections: readonly SectionReview[],
): PublishedReview {
  const conflicts: PublishedConflict[] = [];
  const summary: PublishedSummary[] = [];
  const change: PublishedChange = {};
  let surveyImpact: Extract<PublishedReview, { kind: "ready" }>["surveyImpact"];
  for (const { section, review } of sections) {
    if (review.kind === "blocked") return review;
    if (review.kind === "satisfied") continue;
    if (review.kind === "conflict") {
      if (!review.conflicts.length)
        throw new Error("Missing published activity conflicts");
      for (const item of review.conflicts)
        conflicts.push({ ...item, key: `${section}:${item.key}` });
      continue;
    }
    if (!review.summary.length)
      throw new Error("Missing published activity summary");
    for (const item of review.summary)
      summary.push({ ...item, section, key: `${section}:${item.key}` });

    // Setup, result preference and visibility share one setup object.
    // Silently replacing another section's reviewed edit is never safe.
    const { setup, participation, survey } = review.change;
    if (
      (participation && change.participation) ||
      (survey && change.survey) ||
      (setup &&
        Object.keys(setup).some((key) =>
          Object.hasOwn(change.setup ?? {}, key),
        ))
    )
      throw new Error("Overlapping published activity edits");
    if (setup) change.setup = { ...change.setup, ...setup };
    if (participation) change.participation = participation;
    if (survey) {
      change.survey = survey;
      surveyImpact = review.surveyImpact;
    }
  }
  if (!conflicts.length)
    return summary.length
      ? { kind: "ready", change, summary, surveyImpact }
      : { kind: "satisfied" };
  return {
    kind: "conflict",
    conflicts,
    resolve(choices) {
      return combinePublishedReviews(
        sections.map(({ section, review }) => {
          if (review.kind !== "conflict") return { section, review };
          const local = new Map<string, EditChoice>();
          for (const { key } of review.conflicts) {
            const choice = choices.get(`${section}:${key}`);
            if (choice) local.set(key, choice);
          }
          return { section, review: review.resolve(local) };
        }),
      );
    },
  };
}
