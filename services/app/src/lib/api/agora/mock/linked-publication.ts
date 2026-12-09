import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
import {
  isLinkedSourceReady,
  type LinkedConversation,
  type LinkedConversationSource,
  storedLinkedReview,
} from "$logic/agora/linked-conversation.js";

import { resolveLinkedSetup } from "../compose-setup.js";
import type {
  ConversationSetup,
  CreatedProjectConversation,
} from "../conversation-setup.js";

/** Freeze the selected source content. Participant responses stay participant-owned
 * in the new Gathering; they must never become editable facilitator seeds. */
export function prepareLinkedPublication({
  link,
  source,
  setup,
  participants,
  newId,
}: {
  link: LinkedConversation;
  source: LinkedConversationSource | undefined;
  setup: ConversationSetup;
  participants: readonly GatheringParticipantResponse[];
  newId: () => string;
}) {
  if (
    !source ||
    !isLinkedSourceReady(source) ||
    source.conversationType === "prioritizing"
  )
    return undefined;
  if (
    setup.conversationType === "gathering" &&
    source.responseVisibility === "facilitators" &&
    setup.responseVisibility === "everyone"
  )
    return undefined;
  if (
    source.conversationType === "gathering" &&
    setup.conversationType === "prioritizing" &&
    setup.prioritizationType === "comparisons" &&
    setup.allowParticipantStatements
  )
    return undefined;
  const resolved = resolveLinkedSetup({ setup, source, link });
  if (!resolved) return undefined;
  // Mapping retains activity-level credit. Its accepted wording is already in
  // setup; raw Gathering answers and review decisions belong to the draft.
  const frozenContributions =
    setup.conversationType === "polis" ? [] : resolved.selected;
  const copiedParticipantResponses: NonNullable<
    CreatedProjectConversation["copiedParticipantResponses"]
  > = [];
  if (setup.conversationType === "gathering" && participants.length) {
    const chosen = new Set(
      resolved.selected
        .filter((row) => row.isSeed === false)
        .map((row) => row.id),
    );
    for (const row of participants) {
      if (chosen.has(row.responseSlugId))
        copiedParticipantResponses.push({
          ...row,
          responseSlugId: newId(),
          answers: [...row.answers],
        });
    }
  }
  return {
    setup: resolved.setup,
    linkedConversation: {
      sourceId: source.id,
      selection: "specific",
      selectedIds: frozenContributions.map((row) => row.id),
      reviews:
        setup.conversationType === "prioritizing"
          ? resolved.reviews
              .filter((row) => row.content !== row.latestContent)
              .map(storedLinkedReview)
          : [],
      closeSourceOnPublish:
        source.status === "open" && link.closeSourceOnPublish,
    },
    linkedSourceAtPublish: {
      id: source.id,
      title: source.title,
      description: source.description,
      conversationType: source.conversationType,
      status: source.status,
      contributions: frozenContributions,
      ...(setup.conversationType !== "polis" && {
        responseFormat: source.responseFormat,
        responseVisibility: source.responseVisibility,
      }),
    },
    ...(copiedParticipantResponses.length > 0 && {
      copiedParticipantResponses,
    }),
  } satisfies Pick<
    CreatedProjectConversation,
    | "setup"
    | "linkedConversation"
    | "linkedSourceAtPublish"
    | "copiedParticipantResponses"
  >;
}
