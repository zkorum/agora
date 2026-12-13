import { normalizeUserRichTextHtml } from "../../../../../shared/src/richTextHtml.js";
import type { Dto } from "../../../../../shared/src/types/dto.js";
import {
  compareDraft,
  type Decisions,
  type DraftEdits,
  draftFields,
  type DraftReview,
} from "./draft-edit-comparison.js";
import { reviewRankedItems, reviewSeeds } from "./draft-seed-review.js";
import {
  gatheringChanges,
  type GatheringEdits,
  settingsChanges,
  type SettingsEdits,
} from "./draft-settings-review.js";

type Mapping = ReturnType<typeof Dto.mappingDraftEditor.parse> & {
  conversationBody?: string;
};
type Comparison = ReturnType<typeof Dto.comparisonDraftEditor.parse>;
type Qv = ReturnType<typeof Dto.qvDraftEditor.parse>;
type ComparisonChange = ReturnType<
  typeof Dto.saveComparisonDraftRequest.parse
>["change"];
type QvChange = ReturnType<typeof Dto.saveQvDraftRequest.parse>["change"];
interface Text {
  conversationTitle: string;
  conversationBody?: string;
}
interface TextChange {
  conversationTitle?: string;
  conversationBody?: string | null;
}
export interface MappingDraftChanges extends TextChange {
  seeds?: ReturnType<typeof reviewSeeds>;
}

function textChanges<Body extends string | null>({
  original,
  current,
  mine,
  decisions,
  trimTitle = true,
}: DraftEdits<Text, { conversationTitle?: string; conversationBody?: Body }> & {
  decisions: Decisions;
  trimTitle?: boolean;
}) {
  const changes: { conversationTitle?: string; conversationBody?: Body } = {};
  const conversationTitle = trimTitle
    ? mine.conversationTitle?.trim()
    : mine.conversationTitle;
  const field = draftFields({
    original,
    current,
    mine: { ...mine, conversationTitle },
  });
  if (decisions.keepMine(field("conversationTitle")))
    changes.conversationTitle = conversationTitle;
  if (
    decisions.keepMine(
      field({
        field: "conversationBody",
        normalize: (value: string | null | undefined) =>
          normalizeUserRichTextHtml(value ?? ""),
      }),
    )
  )
    changes.conversationBody = mine.conversationBody;
  return changes;
}

function approvalChanges({
  original,
  current,
  mine,
  decisions,
}: DraftEdits<
  Pick<Comparison["change"], "preModerationEnabledOverride">,
  Pick<ComparisonChange, "preModerationEnabledOverride">
> & { decisions: Decisions }) {
  const approval = mine.preModerationEnabledOverride;
  if (
    approval !== undefined &&
    decisions.keepMine({
      field: "preModerationEnabledOverride",
      original: original.preModerationEnabledOverride ?? null,
      current: current.preModerationEnabledOverride ?? null,
      mine: approval,
    })
  )
    return { preModerationEnabledOverride: approval };
  return {};
}

/** Return a logical batch for the revisioned writer, not a series of
 * requests to the historical single-operation Mapping endpoint. */
export function reviewMappingDraft({
  original: { draft: original },
  current: { draft: current },
  mine,
  retiredIds,
}: DraftEdits<
  { draft: Mapping },
  MappingDraftChanges
>): DraftReview<MappingDraftChanges> {
  return compareDraft({
    original,
    current,
    build(decisions) {
      const changes: MappingDraftChanges = textChanges({
        original,
        current,
        mine,
        decisions,
        trimTitle: false,
      });
      if (mine.seeds?.length) {
        const seeds = reviewSeeds({
          original: original.seedOpinions,
          current: current.seedOpinions,
          mine: mine.seeds,
          retiredIds,
          decisions,
        });
        if (seeds.length) changes.seeds = seeds;
      }
      return changes;
    },
  });
}

/** Both Pairwise and Best–worst scaling use this same resolve and save shape. */
export function reviewComparisonDraft({
  original: { draft: original },
  current: { draft: current },
  mine,
  retiredIds,
}: DraftEdits<
  { draft: Comparison },
  ComparisonChange
>): DraftReview<ComparisonChange> {
  return compareDraft({
    original,
    current,
    build(decisions) {
      const values = {
        original: original.change,
        current: current.change,
        mine,
        decisions,
      };
      const field = draftFields(values);
      const changes: ComparisonChange = {
        ...textChanges(values),
        ...approvalChanges(values),
        ...reviewRankedItems({
          original,
          current,
          mine,
          retiredIds,
          decisions,
        }),
      };
      if (decisions.keepMine(field("comparisonMethod")))
        changes.comparisonMethod = mine.comparisonMethod;
      if (decisions.keepMine(field("allowParticipantStatements")))
        changes.allowParticipantStatements = mine.allowParticipantStatements;
      return changes;
    },
  });
}

export function reviewQvDraft({
  original: { draft: original },
  current: { draft: current },
  mine,
  retiredIds,
}: DraftEdits<{ draft: Qv }, QvChange>): DraftReview<QvChange> {
  return compareDraft({
    original,
    current,
    build(decisions) {
      const values = {
        original: original.change,
        current: current.change,
        mine,
        decisions,
      };
      const field = draftFields(values);
      const changes: QvChange = {
        ...textChanges(values),
        ...reviewRankedItems({
          original,
          current,
          mine,
          retiredIds,
          decisions,
        }),
      };
      if (decisions.keepMine(field("allowOpposition")))
        changes.allowOpposition = mine.allowOpposition;
      return changes;
    },
  });
}

export function reviewGatheringDraft(
  edits: GatheringEdits,
): DraftReview<GatheringEdits["mine"]> {
  const {
    original: { draft: original },
    current: { draft: current },
    mine,
  } = edits;
  return compareDraft({
    original,
    current,
    build(decisions) {
      const values = {
        original: original.change,
        current: current.change,
        mine,
        decisions,
      };
      return {
        ...textChanges(values),
        ...approvalChanges(values),
        ...gatheringChanges({ ...edits, decisions }),
      };
    },
  });
}

export function reviewDraftSettings(
  edits: SettingsEdits,
): DraftReview<SettingsEdits["mine"]> {
  return compareDraft({
    original: edits.original.draft,
    current: edits.current.draft,
    build: (decisions) => settingsChanges({ ...edits, decisions }),
  });
}
