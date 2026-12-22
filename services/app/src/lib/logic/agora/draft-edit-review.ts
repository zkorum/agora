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
  emailUpdateSettingsIssue,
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
export type MappingDraftChanges = Omit<
  Extract<
    ReturnType<typeof Dto.saveMappingDraftRequest.parse>["change"],
    { kind: "batch" }
  >,
  "kind"
>;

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
      const field = draftFields({ original, current, mine });
      if (decisions.keepMine(field("votingPresentation")))
        changes.votingPresentation = mine.votingPresentation;
      if (decisions.keepMine(field("allowParticipantStatements")))
        changes.allowParticipantStatements = mine.allowParticipantStatements;
      if (decisions.keepMine(field("aiLabelingEnabled")))
        changes.aiLabelingEnabled = mine.aiLabelingEnabled;
      if (decisions.keepMine(field("preferredOpinionGroupCount")))
        changes.preferredOpinionGroupCount = mine.preferredOpinionGroupCount;
      if (decisions.keepMine(field("communityResultsVisibility")))
        changes.communityResultsVisibility = mine.communityResultsVisibility;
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

export function draftMethod(change: Comparison["change"] | Qv["change"]) {
  return "allowOpposition" in change ? "qv" : change.comparisonMethod;
}

export function qvDraftVisibility(
  visibility: Comparison["change"]["communityResultsVisibility"],
): Qv["change"]["communityResultsVisibility"] {
  return visibility === "everyone" ? "while_closed" : visibility;
}

function methodSettings(change: ComparisonChange | QvChange) {
  return {
    allowOpposition:
      "allowOpposition" in change ? change.allowOpposition : undefined,
    allowParticipantStatements:
      "allowParticipantStatements" in change
        ? change.allowParticipantStatements
        : undefined,
    preModerationEnabledOverride:
      "preModerationEnabledOverride" in change
        ? change.preModerationEnabledOverride
        : undefined,
  };
}

/** Compare a single method choice across all three destinations. Only emit
 * settings for the chosen branch; selecting a peer's method in a conflict
 * must not carry the losing branch's switches into that peer's payload. */
export function reviewPrioritizingDraft({
  original: { draft: original },
  current: { draft: current },
  mine,
  retiredIds,
}: DraftEdits<
  { draft: Comparison | Qv },
  ComparisonChange | QvChange
>): DraftReview<ComparisonChange | QvChange> {
  return compareDraft<ComparisonChange | QvChange>({
    original,
    current,
    build(decisions) {
      const values = {
        original: original.change,
        current: current.change,
        mine,
        decisions,
      };
      const shared = {
        ...textChanges(values),
        ...reviewRankedItems({
          original,
          current,
          mine,
          retiredIds,
          decisions,
        }),
      };
      const saved = draftMethod(current.change);
      const opening = draftMethod(original.change);
      const settings = {
        original: methodSettings(original.change),
        current: methodSettings(current.change),
        mine: methodSettings(mine),
      };
      const field = draftFields(settings);
      const requested =
        mine.switchTo ??
        ("comparisonMethod" in mine ? mine.comparisonMethod : undefined) ??
        opening;
      // A peer can remove the very switch being edited by changing methods.
      // In that case choosing the switch also chooses its method.
      const dependent =
        requested === opening && (requested === "qv") !== (saved === "qv")
          ? field(
              requested === "qv"
                ? "allowOpposition"
                : "allowParticipantStatements",
            )
          : undefined;
      const method =
        requested &&
        decisions.keepMine({
          field: "comparisonMethod",
          original: opening,
          current: saved,
          mine: requested,
          comparison: dependent,
        })
          ? requested
          : saved;
      // Persist the winning policy across a switch: a missing stored value
      // defaults to everyone for comparisons but only while closed for QV.
      const visibility = decisions.keepMine(
        draftFields(values)("communityResultsVisibility"),
      )
        ? mine.communityResultsVisibility
        : undefined;
      // Other methods have no value for the winning branch's switch. Comparing
      // it to undefined after the method choice would create a new conflict.
      if (method === "qv") {
        const changes: QvChange = shared;
        if (visibility !== undefined || saved !== "qv")
          changes.communityResultsVisibility = qvDraftVisibility(
            visibility ?? current.change.communityResultsVisibility,
          );
        if (saved !== "qv") changes.switchTo = "qv";
        if (
          settings.mine.allowOpposition !== undefined &&
          (saved !== "qv" || decisions.keepMine(field("allowOpposition")))
        )
          changes.allowOpposition = settings.mine.allowOpposition;
        return changes;
      }
      if (saved === "qv") {
        const changes: ComparisonChange = {
          ...shared,
          communityResultsVisibility:
            visibility ?? current.change.communityResultsVisibility,
          switchTo: method,
        };
        const submissions =
          settings.mine.allowParticipantStatements ??
          settings.original.allowParticipantStatements;
        if (submissions !== undefined)
          changes.allowParticipantStatements = submissions;
        if (settings.mine.preModerationEnabledOverride !== undefined)
          changes.preModerationEnabledOverride =
            settings.mine.preModerationEnabledOverride;
        return changes;
      }
      const changes: ComparisonChange = {
        ...shared,
        ...(visibility !== undefined && {
          communityResultsVisibility: visibility,
        }),
        ...approvalChanges({ ...settings, decisions }),
      };
      if (method !== saved) changes.comparisonMethod = method;
      if (decisions.keepMine(field("allowParticipantStatements")))
        changes.allowParticipantStatements =
          settings.mine.allowParticipantStatements;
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
    validate: (changes) =>
      emailUpdateSettingsIssue({
        current: edits.current.settings,
        next: { ...edits.current.settings, ...changes },
        defaults: edits.current.defaults,
        projectParticipationMode: edits.current.projectParticipationMode,
      }),
  });
}
