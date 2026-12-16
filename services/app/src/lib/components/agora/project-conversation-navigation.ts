import type { LinkedCatalogSource } from "$logic/agora/linked-conversation.js";
import type { LinkedConversationCreditView } from "$ui/agora/view-types.js";

import {
  managementConversationHref,
  managementDraftHref,
} from "./management-navigation.js";

export function projectConversationCredit({
  conversation,
  liveSource,
}: {
  conversation: LinkedCatalogSource;
  liveSource: LinkedCatalogSource | undefined;
}): LinkedConversationCreditView | undefined {
  const link = conversation.linkedConversation;
  if (!link) return undefined;
  const live = liveSource?.id === link.sourceId ? liveSource : undefined;
  const frozen = conversation.linkedSourceAtPublish;
  const source =
    conversation.status !== "draft" && frozen?.id === link.sourceId
      ? frozen
      : live;
  if (!source || source.conversationType === "prioritizing")
    return { source: undefined };
  return {
    source: {
      title: source.title,
      conversationType: source.conversationType,
      // Older publication snapshots recorded only the title and type.
      description: source.description ?? live?.description,
      href:
        live &&
        (live.status === "draft"
          ? managementDraftHref(live.slugId)
          : managementConversationHref(live.slugId)),
    },
  };
}
