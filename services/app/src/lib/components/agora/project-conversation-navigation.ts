import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import type { LinkedConversationCreditView } from "$ui/agora/view-types.js";

export function projectConversationCredit({
  hrefFor,
  conversation,
  liveSource,
}: {
  hrefFor: (id: string) => string | undefined;
  conversation: Pick<
    LinkedConversationSource,
    "linkedConversation" | "linkedSourceAtPublish" | "status"
  >;
  liveSource:
    | Pick<
        LinkedConversationSource,
        "id" | "title" | "description" | "conversationType"
      >
    | undefined;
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
      href: live && hrefFor(live.id),
    },
  };
}
