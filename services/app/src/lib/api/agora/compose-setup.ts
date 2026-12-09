import type { draftAuthoringContentSchema } from "$logic/agora/conversation-authoring-content.js";
import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
import {
  compatibleLinkedSource,
  type LinkedContribution,
  linkedContributionReviews,
  type LinkedConversation,
  type LinkedConversationSource,
  type LinkedStatementRow,
  mappingGenerationStatus,
  pinnedLinkedContributionIds,
  selectedLinkedContributions,
} from "$logic/agora/linked-conversation.js";

import type { ConversationSetup } from "./conversation-setup.js";

/** Resolve the linked prefix and inherited settings against one source snapshot. */
function withLinkedContributions({
  setup,
  source,
  selected,
  reviews,
}: {
  setup: ConversationSetup;
  source: LinkedConversationSource;
  selected: readonly LinkedContribution[];
  reviews: readonly LinkedStatementRow[];
}): ConversationSetup | undefined {
  if (setup.conversationType === "gathering") {
    if (!source.responseFormat) return undefined;
    return {
      ...setup,
      responseFormat: source.responseFormat,
      responseVisibility:
        source.responseVisibility === "facilitators"
          ? "facilitators"
          : setup.responseVisibility,
      seedGatheringResponses: [
        ...selected.flatMap((row) =>
          row.isSeed && row.answers ? [row.answers] : [],
        ),
        ...setup.seedGatheringResponses,
      ],
    };
  }
  const imported = reviews
    .filter((row) => row.accepted)
    .map((row) => row.content);
  if (
    setup.conversationType === "prioritizing" &&
    setup.prioritizationType === "qv"
  )
    return {
      ...setup,
      seedStatements: [
        ...imported.map((content) => ({ content })),
        ...setup.seedStatements,
      ],
    };
  const seedOpinions = [...imported, ...setup.seedOpinions];
  if (
    setup.conversationType === "prioritizing" &&
    source.conversationType === "gathering"
  )
    return { ...setup, seedOpinions, allowParticipantStatements: false };
  return { ...setup, seedOpinions };
}

export function composeSetup({
  settings,
  content,
  linkedSource,
}: {
  settings: ConversationEditorSettings;
  content: ReturnType<typeof draftAuthoringContentSchema.parse>;
  linkedSource?: LinkedConversationSource;
}): ConversationSetup | undefined {
  const setup = manualSetup({ settings, content });
  const link = settings.linkedConversation;
  if (!link) return setup;
  if (!setup || !linkedSource) return undefined;
  return resolveLinkedSetup({ setup, source: linkedSource, link })?.setup;
}

export function resolveLinkedSetup({
  setup,
  source,
  link,
}: {
  setup: ConversationSetup;
  source: LinkedConversationSource;
  link: LinkedConversation;
}) {
  if (
    link.sourceId !== source.id ||
    !compatibleLinkedSource({
      sourceType: source.conversationType,
      targetType: setup.conversationType,
    })
  )
    return undefined;
  if (
    setup.conversationType === "polis" &&
    mappingGenerationStatus({ link, source, now: Date.now() }) !== "ready"
  )
    return undefined;
  const selected = selectedLinkedContributions({
    source,
    link,
    targetType: setup.conversationType,
  });
  // Prioritization previews and copies the selected statements still available
  // at publication. Mapping and amendments require every pinned input.
  if (setup.conversationType !== "prioritizing") {
    const pins = pinnedLinkedContributionIds({
      link,
      targetType: setup.conversationType,
    });
    if (pins && selected.length !== pins.length) return undefined;
  }
  const reviews = linkedContributionReviews({
    selected,
    targetType: setup.conversationType,
    previous: link,
  });
  const resolved = withLinkedContributions({
    setup,
    source,
    selected,
    reviews,
  });
  return resolved && { setup: resolved, selected, reviews };
}

export function manualSetup({
  settings,
  content,
}: {
  settings: ConversationEditorSettings;
  content: ReturnType<typeof draftAuthoringContentSchema.parse>;
}): ConversationSetup | undefined {
  const base = { title: settings.title, description: settings.description };
  const p = settings.participation;
  if (p.kind === "gathering") {
    if (p.gatheringMode === "amend" && !settings.linkedConversation)
      return undefined;
    return {
      ...base,
      conversationType: "gathering",
      allowNewResponses: p.allowNewResponses,
      responseVisibility: p.responseVisibility,
      responseFormat: content.format,
      seedGatheringResponses: content.responses.map((row) => row.answers),
    };
  }
  const statements = content.statements.map((seed) => seed.content);
  if (p.kind === "polis")
    return {
      ...base,
      conversationType: "polis",
      display: p.display,
      allowNewOpinions: p.allowNewOpinions,
      seedOpinions: statements,
    };
  if (p.method === undefined) return undefined;
  if (p.method === "qv")
    return {
      ...base,
      conversationType: "prioritizing",
      prioritizationType: "qv",
      allowOpposition: p.allowOpposition,
      ...(p.rankingConfig && { rankingConfig: p.rankingConfig }),
      seedStatements: statements.map((content) => ({
        content,
      })),
    };
  return {
    ...base,
    conversationType: "prioritizing",
    prioritizationType: "comparisons",
    comparisonMethod: p.method,
    allowParticipantStatements: p.allowParticipantStatements,
    seedOpinions: statements,
  };
}
