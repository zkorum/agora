import type { DetectedSourceLanguageCode } from "../../../../../shared/src/languages.js";
import type { GatheringResponseFormat } from "./gathering-format.js";
import type { PrioritizationMethod } from "./prioritization-method.js";

type LinkedContributionReview =
  | { id: string; accepted: true; content: string; originalContent?: string }
  | {
      id: string;
      accepted: false;
      content?: string;
      originalContent?: string;
      dismissed?: boolean;
    };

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

export interface LinkedSourceSelection {
  sourceId: string;
  selectedIds?: string[];
  seenResponseIds?: string[];
  mappingOutputLanguageCode?: DetectedSourceLanguageCode;
}

export interface LinkedConversation extends LinkedSourceSelection {
  selection: "all" | "specific";
  selectedIds: string[];
  mappingInputMode?: "planned" | "current";
  reviews: LinkedContributionReview[];
  closeSourceOnPublish: boolean;
}

export type LinkedConversationType = "gathering" | "polis" | "prioritizing";
export interface LinkedContribution {
  id: string;
  content: string;
  answers?: { fieldId: string; value: string }[];
  isSeed?: boolean;
}

export type LinkedSourceAtPublish = Pick<
  LinkedConversationSource,
  "id" | "title" | "description"
> & {
  conversationType: "gathering" | "polis";
};

export interface LinkedConversationSource {
  id: string;
  title: string;
  description?: string;
  sourceLanguageCode?: DetectedSourceLanguageCode;
  conversationType: LinkedConversationType;
  prioritizationMethod?: PrioritizationMethod;
  status: "draft" | "open" | "closed";
  allowNewResponses?: boolean;
  readonly contributions: LinkedContribution[];
  responseFormat?: GatheringResponseFormat;
  responseVisibility?: "everyone" | "facilitators";
  linkedConversation?: LinkedConversation;
  linkedSourceAtPublish?: LinkedSourceAtPublish;
}

// Draft and published slugs are unique in separate tables. In a mixed
// catalog, id identifies the row; only slugId belongs in a URL or request.
export interface LinkedCatalogSource extends LinkedConversationSource {
  slugId: string;
}

export function draftActivityKey(draftSlugId: string) {
  return `draft:${draftSlugId}`;
}

export function managementActivityKey(
  activity: { draftSlugId: string } | { conversationSlugId: string },
) {
  return "draftSlugId" in activity
    ? draftActivityKey(activity.draftSlugId)
    : activity.conversationSlugId;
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

function pinnedLinkedContributionIds({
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
    : link.reviews.map((row) => row.id);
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
  if (!link.seenResponseIds) return [];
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
}: {
  source: LinkedConversationSource;
  targetType: LinkedConversationType;
  selection?: LinkedConversation["selection"];
  mappingOutputLanguageCode?: LinkedConversation["mappingOutputLanguageCode"];
  selectedIds?: readonly string[];
  seenResponseIds?: readonly string[];
  previous?: LinkedConversation;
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
  return link;
}

type SourceSummary = Pick<
  LinkedConversationSource,
  "id" | "conversationType" | "status" | "linkedConversation"
>;
export interface LinkedConversationSuggestion {
  targetType: LinkedConversationType;
  sourceId: string;
}
function nextLinkedConversationSuggestions({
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

function lastPublishedConversationId(
  sources: readonly LinkedConversationSource[],
) {
  for (let index = sources.length - 1; index >= 0; index--) {
    if (sources[index].status !== "draft") return sources[index].id;
  }
  return undefined;
}

// The signed source catalog supplies direct relationships, not the saved
// interleaving of draft and published activities. Never infer the project tail
// from a partial page or while the two reads disagree about membership.
export function orderedLinkedConversations({
  sources,
  conversations,
}: {
  sources: readonly LinkedCatalogSource[];
  conversations: readonly (Pick<
    LinkedConversationSource,
    "prioritizationMethod"
  > &
    (
      | { status: "draft"; draftSlugId: string }
      | { status: "open" | "closed"; conversationSlugId: string }
    ))[];
}): LinkedCatalogSource[] | undefined {
  if (sources.length !== conversations.length) return;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const ordered: LinkedCatalogSource[] = [];
  for (const card of conversations) {
    const id = managementActivityKey(card);
    const source = byId.get(id);
    if (!source) return;
    byId.delete(id);
    ordered.push({
      ...source,
      prioritizationMethod: card.prioritizationMethod,
    });
  }
  return ordered;
}

interface LinkedNextInput<
  T extends LinkedConversationSource = LinkedConversationSource,
> {
  sources: readonly T[];
  anchorId: string;
  context: "project" | "activity";
}

export function facilitatorLinkedNext<T extends LinkedConversationSource>({
  sources,
  anchorId,
  context,
}: LinkedNextInput<T>): {
  suggestions: LinkedConversationSuggestion[];
  followUps: T[];
} {
  if (
    context === "project" &&
    sources.at(-1)?.id !== anchorId &&
    lastPublishedConversationId(sources) !== anchorId
  )
    return { suggestions: [], followUps: [] };
  const anchor = sources.find((row) => row.id === anchorId);
  if (!anchor) return { suggestions: [], followUps: [] };
  const linkedSource = sources.find(
    (row) => row.id === anchor.linkedConversation?.sourceId,
  );
  const suggestions = nextLinkedConversationSuggestions({
    source: anchor,
    linkedSource,
    planDraft: anchor.status === "draft",
  });
  // An amendment suggested on a Mapping or Prioritizing activity belongs to
  // its direct Gathering source. Don't match siblings of other kinds or walk
  // back through an amendment to the original collection.
  const followUps = sources.filter((row) =>
    suggestions.some(
      ({ sourceId, targetType }) =>
        row.linkedConversation?.sourceId === sourceId &&
        row.conversationType === targetType,
    ),
  );
  return { suggestions: followUps.length ? [] : suggestions, followUps };
}

export function facilitatorLinkedNextOptions(input: LinkedNextInput) {
  return facilitatorLinkedNext(input).suggestions;
}
