import { SvelteMap } from "svelte/reactivity";

import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";

import { parseGatheringAnswers } from "../../../../../shared/src/gathering.js";

/** Older demo tabs held plaintext responses. Discard only those keys; never
 * hydrate them into a new workspace whose participant may be different. */
export function discardLegacyGatheringResponses() {
  try {
    const storage = window.sessionStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith("agora:participant:gathering:v1:"))
        storage.removeItem(key);
    }
  } catch {
    // Storage can be blocked. Never read or migrate legacy response content.
  }
}

/** One workspace identity only. Response text must not be copied to an
 * opener's new tab, restored after logout, or stored alongside facilitator data. */
export function createLocalParticipantGathering() {
  const submitted = new SvelteMap<string, GatheringParticipantResponse>();
  const copies = new Map<string, GatheringParticipantResponse>();

  function copiedResponse(conversation: CreatedProjectConversation) {
    const source = conversation.linkedSourceAtPublish;
    const link = conversation.linkedConversation;
    if (
      !link ||
      source?.id !== link.sourceId ||
      source.conversationType !== "gathering" ||
      conversation.setup.conversationType !== "gathering" ||
      (conversation.setup.responseVisibility === "everyone" &&
        source.responseVisibility !== "everyone")
    )
      return undefined;
    const previous = copies.get(conversation.id);
    if (previous) return previous;
    const row = submitted.get(link.sourceId) ?? copies.get(link.sourceId);
    if (
      !row ||
      (link.selection === "specific" &&
        !link.selectedIds.includes(row.responseSlugId))
    )
      return undefined;
    // The session establishes authorship; the publication establishes which
    // version was copied, including for older "all" selections.
    const published = source.contributions.find(
      (item) => item.id === row.responseSlugId && item.isSeed === false,
    );
    if (!published?.answers) return undefined;
    let answers: GatheringParticipantResponse["answers"];
    try {
      answers = parseGatheringAnswers({
        format: conversation.setup.responseFormat,
        answers: published.answers,
      });
    } catch {
      return undefined;
    }
    const copy = { ...row, responseSlugId: crypto.randomUUID(), answers };
    copies.set(conversation.id, copy);
    return copy;
  }

  function save({
    conversationId,
    answers,
  }: {
    conversationId: string;
    answers: GatheringParticipantResponse["answers"];
  }) {
    const existing =
      submitted.get(conversationId) ?? copies.get(conversationId);
    submitted.set(conversationId, {
      responseSlugId: existing?.responseSlugId ?? crypto.randomUUID(),
      savedAt: new Date().toISOString(),
      isSeed: false,
      answers,
    });
  }

  return {
    savedResponse: (conversationId: string) => submitted.get(conversationId),
    copiedResponse,
    save,
  };
}
