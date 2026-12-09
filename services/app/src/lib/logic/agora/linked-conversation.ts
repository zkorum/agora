import { z } from "zod";

import {
  type DetectedSourceLanguageCode,
  ZodSupportedSpokenLanguageCodes,
} from "../../../../../shared/src/languages.js";
import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import {
  hasVisiblePlainText,
  MAX_LENGTH_OPINION,
} from "../../../../../shared/src/shared.js";
import { draftAuthoringContentSchema } from "./conversation-authoring-content.js";
import type { GatheringResponseFormat } from "./gathering-format.js";
import type { MappingGroupSolution } from "./polis-analysis.js";
import { prioritizationItemText } from "./prioritization-item.js";
import type { PrioritizationMethod } from "./prioritization-method.js";

const reviewFields = {
  id: z.string().min(1),
  content: z.string(),
  originalContent: z.string().optional(),
};
const linkedContributionReviewSchema = z.discriminatedUnion("accepted", [
  z.strictObject({ ...reviewFields, accepted: z.literal(true) }),
  z.strictObject({
    ...reviewFields,
    accepted: z.literal(false),
    dismissed: z.boolean().optional(),
    // Older unchecked reviews may only contain an exclusion, without wording.
    content: reviewFields.content.optional(),
  }),
]);
export type LinkedContributionReview = z.infer<
  typeof linkedContributionReviewSchema
>;

// Pending suggestions exist in older stored batches. New edits only update
// the statement or remove it.
export type LinkedContributionReviewChange =
  | Extract<LinkedContributionReview, { accepted: true }>
  | { id: string; accepted: false };

/** A selected source row resolved against the draft's saved edit or exclusion. */
export type LinkedStatementRow = {
  readonly id: string;
  readonly content: string;
  readonly originalContent: string | undefined;
  readonly latestContent: string;
} & (
  | { readonly accepted: true; readonly dismissed?: never }
  | { readonly accepted: false; readonly dismissed: boolean }
);

const contributionIdsSchema = z
  .array(z.string().min(1))
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Duplicate contribution ID",
  );

export type MappingGenerationStatus = "unprepared" | "preparing" | "ready";

/** A new draft needs the facilitator's choices, not a pre-generated batch.
 * Omitted selectedIds means all; an empty list selects nothing. */
export const linkedSourceSelectionSchema = z.strictObject({
  sourceId: z.uuid(),
  selectedIds: contributionIdsSchema.optional(),
  seenResponseIds: contributionIdsSchema.optional(),
  mappingOutputLanguageCode: z
    .enum(ZodSupportedSpokenLanguageCodes.options)
    .optional(),
});
export type LinkedSourceSelection = z.infer<typeof linkedSourceSelectionSchema>;

export const linkedConversationSchema = z
  .strictObject({
    sourceId: z.string().min(1),
    selection: z.enum(["all", "specific"]),
    mappingInputMode: z.enum(["planned", "current", "ongoing"]).optional(),
    // Includes unchecked responses so only later arrivals are offered as new.
    seenResponseIds: contributionIdsSchema.optional(),
    // The simulated completion time survives navigation and reload.
    mappingGeneration: z
      .strictObject({
        readyAt: z.number().int().nonnegative(),
        inputIds: contributionIdsSchema,
      })
      .optional(),
    mappingOutputLanguageCode:
      linkedSourceSelectionSchema.shape.mappingOutputLanguageCode,
    selectedIds: contributionIdsSchema,
    reviews: z
      .array(linkedContributionReviewSchema)
      .refine(
        (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
        "Duplicate contribution review",
      ),
    closeSourceOnPublish: z.boolean(),
  })
  .refine(
    ({
      mappingInputMode,
      selection,
      selectedIds,
      reviews,
      mappingGeneration,
    }) => {
      switch (mappingInputMode) {
        case "ongoing":
          return selection === "all" && selectedIds.length === 0;
        case "current": {
          if (selection !== "specific") return false;
          if (!mappingGeneration) return true;
          const pins = new Set(selectedIds);
          return mappingGeneration.inputIds.every((id) => pins.has(id));
        }
        case "planned":
          return (
            !mappingGeneration &&
            selection === "specific" &&
            !selectedIds.length &&
            !reviews.length
          );
        case undefined:
          return !mappingGeneration; // Legacy links and other activity types.
      }
    },
    "Mapping response mode does not match the saved selection",
  );
export type LinkedConversation = z.infer<typeof linkedConversationSchema>;
export type LinkedConversationType = "gathering" | "polis" | "prioritizing";
export const linkedContributionSchema = z.strictObject({
  id: z.string().min(1),
  content: z.string(),
  answers:
    draftAuthoringContentSchema.shape.responses.element.shape.answers.optional(),
  isSeed: z.boolean().optional(),
});
export type LinkedContribution = z.infer<typeof linkedContributionSchema>;
export const linkedSourceAtPublishSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  description: z.string().optional(),
  conversationType: z.enum(["gathering", "polis"]),
  status: z.enum(["draft", "open", "closed"]),
  contributions: z.array(linkedContributionSchema),
  responseFormat: draftAuthoringContentSchema.shape.format.optional(),
  responseVisibility: z.enum(["everyone", "facilitators"]).optional(),
});
export type LinkedSourceAtPublish = z.infer<typeof linkedSourceAtPublishSchema>;

export interface LinkedConversationSource {
  id: string;
  title: string;
  description?: string;
  sourceLanguageCode?: DetectedSourceLanguageCode;
  sampleMappingStatement?: (input: {
    response: LinkedContribution;
    language: DetectedSourceLanguageCode | undefined;
  }) => string | undefined;
  conversationType: LinkedConversationType;
  prioritizationMethod?: PrioritizationMethod;
  status: "draft" | "open" | "closed";
  allowNewResponses?: boolean;
  /** Only report a known absence; setup readiness does not establish group availability. */
  noMappingGroups?: true;
  mappingSolution?: MappingGroupSolution;
  activitySurvey?: ProjectSurvey;
  /** Validity of this source's saved setup and its dependency chain. */
  openable?: boolean;
  readonly contributions: LinkedContribution[];
  responseFormat?: GatheringResponseFormat;
  responseVisibility?: "everyone" | "facilitators";
  linkedConversation?: LinkedConversation;
  linkedSourceAtPublish?: LinkedSourceAtPublish;
}

export function isLinkedSourceReady(source: LinkedConversationSource): boolean {
  return source.openable ?? source.status !== "draft";
}

export function compatibleLinkedSource({
  sourceType,
  targetType,
}: {
  sourceType: LinkedConversationType;
  targetType: LinkedConversationType;
}) {
  return (
    sourceType === "gathering" ||
    (sourceType === "polis" && targetType === "prioritizing")
  );
}

export function eligibleLinkedSources({
  sources,
  targetId,
  targetType,
}: {
  sources: readonly LinkedConversationSource[];
  targetId?: string;
  targetType: LinkedConversationType;
}) {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const canReachRoot = new Map<string, boolean>();
  if (targetId !== undefined) canReachRoot.set(targetId, false);
  function hasValidAncestry(source: LinkedConversationSource) {
    const path = new Set<string>();
    let ancestor = source;
    let valid = false;
    while (!path.has(ancestor.id)) {
      const cached = canReachRoot.get(ancestor.id);
      if (cached !== undefined) {
        valid = cached;
        break;
      }
      path.add(ancestor.id);
      const link = ancestor.linkedConversation;
      if (!link) {
        valid = true;
        break;
      }
      const parent = byId.get(link.sourceId);
      if (
        !parent ||
        !compatibleLinkedSource({
          sourceType: parent.conversationType,
          targetType: ancestor.conversationType,
        })
      )
        break;
      ancestor = parent;
    }
    for (const id of path) canReachRoot.set(id, valid);
    return valid;
  }
  return sources.filter(
    (source) =>
      compatibleLinkedSource({
        sourceType: source.conversationType,
        targetType,
      }) && hasValidAncestry(source),
  );
}

export function pinnedLinkedContributionIds({
  link,
  targetType,
}: {
  link: LinkedConversation;
  targetType: LinkedConversationType;
}) {
  if (targetType === "polis") return mappingResponseIds(link);
  return link.selection === "specific" ? link.selectedIds : undefined;
}

function mappingResponseIds(link: LinkedConversation) {
  return link.selection === "specific"
    ? link.selectedIds
    : (link.mappingGeneration?.inputIds ?? link.reviews.map((row) => row.id));
}

function isDismissed(review: LinkedContributionReview) {
  return !review.accepted && review.dismissed !== false;
}

export function retainedMappingResponseIds(link: LinkedConversation) {
  const dismissed = new Set(
    link.reviews.filter(isDismissed).map((row) => row.id),
  );
  const ids = mappingResponseIds(link);
  return dismissed.size ? ids.filter((id) => !dismissed.has(id)) : ids;
}

function knownMappingResponseIds(link: LinkedConversation | undefined) {
  const seen = new Set(link?.seenResponseIds);
  if (link) {
    for (const id of mappingResponseIds(link)) seen.add(id);
    for (const review of link.reviews) seen.add(review.id);
  }
  return seen;
}

export function pendingMappingResponseIds({
  link,
  source,
}: {
  link: LinkedConversation;
  source: LinkedConversationSource;
}) {
  if (
    source.id !== link.sourceId ||
    source.conversationType !== "gathering" ||
    source.status === "draft"
  )
    return [];
  // An old ongoing batch tracked every response. Other old links need their
  // workspace-load baseline before we can distinguish arrivals from unchecked rows.
  if (
    !link.seenResponseIds &&
    !(link.mappingInputMode === "ongoing" && link.mappingGeneration)
  )
    return [];
  const seen = knownMappingResponseIds(link);
  const pending: string[] = [];
  for (const { id } of source.contributions)
    if (!seen.has(id)) pending.push(id);
  return pending;
}

export function selectedLinkedContributions({
  source,
  link,
  targetType,
}: {
  source: LinkedConversationSource;
  link: LinkedConversation;
  targetType: LinkedConversationType;
}) {
  if (link.sourceId !== source.id) return [];
  if (targetType === "polis" && source.status === "draft") return [];
  const ids = pinnedLinkedContributionIds({ link, targetType });
  if (ids?.length === 0) return [];
  let selected = source.contributions;
  if (ids) {
    const byId = new Map(selected.map((row) => [row.id, row]));
    selected = ids.flatMap((id) => byId.get(id) ?? []);
  }
  // Only Prioritizing exclusions remove inputs; Mapping reviews decide outputs.
  if (targetType !== "prioritizing" || !link.reviews.length) return selected;
  const excluded = new Set(
    link.reviews.filter((row) => !row.accepted).map((row) => row.id),
  );
  return excluded.size
    ? selected.filter((row) => !excluded.has(row.id))
    : selected;
}

export function generatePendingMappingStatements({
  source,
  link,
}: {
  source: LinkedConversationSource;
  link: LinkedConversation;
}): LinkedConversation {
  const pending = pendingMappingResponseIds({ source, link });
  if (!pending.length) return link;
  return selectLinkedConversation({
    source,
    previous: link,
    targetType: "polis",
    mappingOutputLanguageCode: link.mappingOutputLanguageCode,
    selection: "specific",
    selectedIds: [...retainedMappingResponseIds(link), ...pending],
  });
}

/** An empty Mapping pins zero responses. Other follow-ups keep their live "all" selection. */
export function initialSelectionWithoutChoices({
  source,
  targetType,
}: {
  source: LinkedConversationSource;
  targetType: LinkedConversationType;
}): LinkedSourceSelection | undefined {
  if (source.contributions.length > 0) return undefined;
  return targetType === "polis"
    ? { sourceId: source.id, selectedIds: [], seenResponseIds: [] }
    : { sourceId: source.id };
}

export function selectLinkedConversation({
  source,
  targetType,
  selection,
  mappingOutputLanguageCode,
  selectedIds = [],
  seenResponseIds,
  previous,
  now = Date.now(),
}: {
  source: LinkedConversationSource;
  targetType: LinkedConversationType;
  selection?: LinkedConversation["selection"];
  mappingOutputLanguageCode?: LinkedConversation["mappingOutputLanguageCode"];
  selectedIds?: readonly string[];
  seenResponseIds?: readonly string[];
  previous?: LinkedConversation;
  now?: number;
}): LinkedConversation {
  const prior = previous?.sourceId === source.id ? previous : undefined;
  const link: LinkedConversation = {
    sourceId: source.id,
    selection: selection ?? "all",
    selectedIds: selection === "specific" ? [...new Set(selectedIds)] : [],
    reviews: [],
    closeSourceOnPublish: prior?.closeSourceOnPublish ?? true,
  };
  if (targetType === "gathering") return link;
  if (targetType === "prioritizing") {
    // Keep only facilitator decisions in the draft. Untouched rows are
    // resolved from the source for both the preview and publication.
    if (!prior) return link;
    const ids = new Set(link.selectedIds);
    link.reviews = prior.reviews.filter(
      (row) => link.selection === "all" || ids.has(row.id),
    );
    return link;
  }
  link.mappingOutputLanguageCode = mappingOutputLanguageCode;
  link.selection = "specific";
  const availableIds =
    source.status === "draft" ? [] : source.contributions.map((row) => row.id);
  const seen = knownMappingResponseIds(prior);
  for (const id of seenResponseIds ?? availableIds) seen.add(id);
  link.seenResponseIds = [...seen];
  if (source.status === "draft") {
    return { ...link, mappingInputMode: "planned", selectedIds: [] };
  }
  link.mappingInputMode = "current";
  if (selection !== "specific") link.selectedIds = availableIds;
  return prepareMappingGeneration({ source, link, prior, now });
}

function prepareMappingGeneration({
  source,
  link,
  prior,
  now,
}: {
  source: LinkedConversationSource;
  link: LinkedConversation;
  prior: LinkedConversation | undefined;
  now: number;
}) {
  const { mappingOutputLanguageCode } = link;
  const responses = new Map(source.contributions.map((row) => [row.id, row]));
  const inputIds: string[] = [];
  const batch = prior?.mappingGeneration;
  const sameLanguage =
    mappingOutputLanguageCode === prior?.mappingOutputLanguageCode;
  const preparedIds = new Set(batch?.inputIds);
  const decisions = new Map(
    prior?.reviews.map((review) => [review.id, review]),
  );
  let readyAt = batch?.readyAt ?? now;
  for (const id of link.selectedIds) {
    const response = responses.get(id);
    const decision = decisions.get(id);
    const dismissed = decision !== undefined && isDismissed(decision);
    const saved = dismissed ? undefined : decision;
    if (!response) {
      // Retain a facilitator edit across withdrawal, never the source excerpt.
      if (!saved) continue;
      const edit = editedMappingWording({ review: saved, preparedIds });
      if (edit !== undefined)
        link.reviews.push({ id, content: edit, accepted: true });
      continue;
    }
    inputIds.push(id);
    if (sameLanguage && preparedIds.has(id) && !dismissed) {
      if (!saved) continue; // This response didn't produce a statement.
      if (saved.content) {
        link.reviews.push({
          id,
          content: saved.content,
          originalContent: saved.originalContent,
          accepted: true,
        });
        continue;
      }
    }
    readyAt = now + 3000;
    // Never replace a facilitator's edit. An untouched legacy copy of the
    // first answer can be upgraded to generated wording on explicit Apply.
    const suggestedText =
      source.sampleMappingStatement?.({
        response,
        language: mappingOutputLanguageCode ?? source.sourceLanguageCode,
      }) ?? extractMappingStatement(response);
    const edit = saved && editedMappingWording({ review: saved, preparedIds });
    const content = edit ?? suggestedText;
    if (!content) continue;
    link.reviews.push({
      id: response.id,
      accepted: true,
      content,
      ...(edit !== undefined &&
        edit !== suggestedText && { originalContent: suggestedText }),
    });
  }
  link.mappingGeneration = {
    inputIds,
    readyAt: inputIds.length ? readyAt : now,
  };
  return link;
}

function editedMappingWording({
  review,
  preparedIds,
}: {
  review: LinkedContributionReview;
  preparedIds: ReadonlySet<string>;
}) {
  // For prepared rows, a missing baseline means the generated wording was
  // never edited. Older saved edits and off-batch edits can lack a baseline.
  if (review.originalContent === undefined)
    return preparedIds.has(review.id) ? undefined : review.content;
  return review.content === review.originalContent ? undefined : review.content;
}

export function mappingGenerationStatus({
  link,
  source,
  now,
}: {
  link: LinkedConversation;
  source: LinkedConversationSource;
  now: number;
}): MappingGenerationStatus {
  const batch = link.mappingGeneration;
  if (!batch)
    return link.mappingInputMode === "ongoing" ||
      link.mappingInputMode === "current"
      ? "unprepared"
      : "ready";
  if (
    batch.inputIds.length < link.selectedIds.length &&
    source.status !== "draft"
  ) {
    // A pin can be unavailable when an old draft is first prepared. If it
    // returns later, prepare its statement before allowing publication.
    const prepared = new Set(batch.inputIds);
    const missing = new Set(link.selectedIds.filter((id) => !prepared.has(id)));
    if (source.contributions.some((row) => missing.has(row.id)))
      return "unprepared";
  }
  return now < batch.readyAt ? "preparing" : "ready";
}

export function updateMappingStatementReview({
  link,
  review,
  current,
}: {
  link: LinkedConversation;
  review: LinkedContributionReviewChange;
  current: LinkedStatementRow;
}): LinkedConversation {
  let decision: LinkedContributionReview;
  if (review.accepted) {
    const originalContent = review.originalContent ?? current.originalContent;
    decision = {
      ...review,
      originalContent:
        link.mappingGeneration && originalContent === review.content
          ? undefined
          : originalContent,
    };
  } else if (link.mappingInputMode === "current") {
    return {
      ...link,
      selectedIds: link.selectedIds.filter((id) => id !== review.id),
      mappingGeneration: link.mappingGeneration && {
        ...link.mappingGeneration,
        inputIds: link.mappingGeneration.inputIds.filter(
          (id) => id !== review.id,
        ),
      },
      reviews: link.reviews.filter((row) => row.id !== review.id),
    };
  } else {
    // Older links require an explicit exclusion. Never retain its wording.
    decision = { id: review.id, accepted: false, dismissed: true };
  }
  const reviews = [...link.reviews];
  const index = reviews.findIndex((row) => row.id === review.id);
  if (index < 0) reviews.push(decision);
  else reviews[index] = decision;
  return { ...link, reviews };
}

function legacyMappingStatementContent(row: LinkedContribution) {
  const text = (
    row.answers?.find(({ value }) => hasVisiblePlainText(value))?.value ??
    prioritizationItemText(row.content)
  ).trim();
  return text.length <= MAX_LENGTH_OPINION
    ? text
    : Array.from(text).slice(0, MAX_LENGTH_OPINION).join("");
}

/** Custom Gatherings have no scripted examples. Extract a complete sentence
 * from the most substantive answer instead of inventing a claim or using a
 * short title/location as a voting statement. */
function extractMappingStatement(row: LinkedContribution) {
  let detail = "";
  for (const { value } of row.answers ?? []) {
    const text = value.trim();
    if (text.length > detail.length && hasVisiblePlainText(text)) detail = text;
  }
  const text = row.answers
    ? detail
    : prioritizationItemText(row.content).trim();
  const sentence = /^.*?(?:[.!?](?=\s|$)|[。！？])/su.exec(text)?.[0] ?? text;
  if (sentence.length <= MAX_LENGTH_OPINION) return sentence;
  const characters = Array.from(sentence);
  return characters.length <= MAX_LENGTH_OPINION
    ? sentence
    : characters
        .slice(0, MAX_LENGTH_OPINION - 1)
        .join("")
        .trimEnd() + "…";
}

/** Source wording stays live; store only the draft's baseline and decision. */
export function storedLinkedReview({
  id,
  content,
  accepted,
  dismissed,
  originalContent,
}: LinkedStatementRow): LinkedContributionReview {
  return accepted
    ? { id, content, accepted, originalContent }
    : { id, content, accepted, originalContent, dismissed };
}

export function linkedContributionReviews({
  selected,
  targetType,
  previous,
}: {
  selected: readonly LinkedContribution[];
  targetType: LinkedConversationType;
  previous: LinkedConversation | undefined;
}): LinkedStatementRow[] {
  if (targetType === "gathering") return [];
  const reviews = new Map(
    previous?.reviews.map((review) => [review.id, review]),
  );
  const generated =
    targetType === "polis" && previous?.mappingGeneration !== undefined;
  return selected.flatMap((row): LinkedStatementRow[] => {
    const existing = reviews.get(row.id);
    if (generated && !existing?.content) return [];
    const latestContent = generated
      ? (existing?.originalContent ?? existing?.content ?? "")
      : targetType === "polis"
        ? legacyMappingStatementContent(row)
        : row.content;
    const content = existing?.content ?? latestContent;
    // Older drafts saved the edit without its source wording. If the two
    // differ, only the current source wording is available to restore.
    const originalContent =
      existing?.originalContent ??
      (content === latestContent ? latestContent : undefined);
    const wording = { id: row.id, content, originalContent, latestContent };
    // Older generated batches stored selected statements pending an extra
    // Add click. Include those statements, but honor explicit removals.
    if (existing?.accepted === false && (!generated || isDismissed(existing)))
      return [
        {
          ...wording,
          accepted: false,
          dismissed: existing.dismissed ?? true,
        },
      ];
    if (targetType === "polis" && !existing && !previous?.mappingInputMode)
      return [{ ...wording, accepted: false, dismissed: false }];
    return [{ ...wording, accepted: true }];
  });
}

type SourceSummary = Pick<
  LinkedConversationSource,
  "id" | "conversationType" | "status" | "linkedConversation"
>;
export interface LinkedConversationSuggestion {
  targetType: LinkedConversationType;
  sourceId: string;
}
export function nextLinkedConversationSuggestions({
  source,
  linkedSource,
  planDraft = false,
}: {
  source: SourceSummary;
  linkedSource: SourceSummary | undefined;
  planDraft?: boolean;
}): LinkedConversationSuggestion[] {
  if (source.status === "draft" && !planDraft) return [];
  const suggestions: LinkedConversationSuggestion[] = [];
  if (source.conversationType !== "prioritizing") {
    suggestions.push({
      targetType: "prioritizing",
      sourceId: source.id,
    });
  }
  if (source.conversationType === "gathering") {
    suggestions.push({
      targetType: "polis",
      sourceId: source.id,
    });
  } else if (
    linkedSource?.conversationType === "gathering" &&
    linkedSource.id === source.linkedConversation?.sourceId
  ) {
    suggestions.push({
      targetType: "gathering",
      sourceId: linkedSource.id,
    });
  }
  return suggestions;
}

export function lastPublishedConversationId(
  sources: readonly LinkedConversationSource[],
) {
  for (let index = sources.length - 1; index >= 0; index--) {
    if (sources[index].status !== "draft") return sources[index].id;
  }
  return undefined;
}

export function facilitatorLinkedNextOptions({
  sources,
  anchorId,
  context,
}: {
  sources: readonly LinkedConversationSource[];
  anchorId: string;
  context: "project" | "activity";
}): LinkedConversationSuggestion[] {
  const anchor = sources.find((row) => row.id === anchorId);
  if (!anchor) return [];
  if (
    context === "project" &&
    sources.at(-1)?.id !== anchorId &&
    lastPublishedConversationId(sources) !== anchorId
  )
    return [];
  const linkedSource = sources.find(
    (row) => row.id === anchor.linkedConversation?.sourceId,
  );
  const suggestions = nextLinkedConversationSuggestions({
    source: anchor,
    linkedSource,
    planDraft: anchor.status === "draft",
  });
  const followUpExists = suggestions.some(({ sourceId, targetType }) =>
    sources.some(
      (row) =>
        row.linkedConversation?.sourceId === sourceId &&
        row.conversationType === targetType,
    ),
  );
  return followUpExists ? [] : suggestions;
}
